// Parses the parts of a script a rule could match, and hands each node to the rules as it is completed, so nothing has to
// be walked or kept afterwards.

import type { AnyNode, Node, Options, TokenType } from 'acorn';
import { Parser, tokTypes } from 'acorn';
import type { Places } from './prefilter';
import { QuietBlocks } from './skip';

/** What reads the nodes of one script. */
export interface Reader {
  visit(node: AnyNode): void;
  /** Rises each time something in the script matters to a rule. */
  marks(): number;
  /** Whether the script talks to the network. */
  network: boolean;
  /** Whether setting `.src` can matter in it, which is the one rule that depends on the rest of the script. */
  readonly createsScript: boolean;
}

/** Function bodies already read in this package with nothing in them, by how they start. */
export type CleanBodies = Map<string, { body: string; network: boolean }[]>;

/** Shorter bodies are quicker to read again than to look up. */
const MIN_BODY = 500;
const START = 200;
/** Bodies remembered for one start, so a package built to fill the list cannot slow the check. */
const MAX_SAME_START = 8;

/** The node types a rule reads. */
const WANTED = new Set(['CallExpression', 'NewExpression', 'ImportExpression', 'AssignmentExpression', 'ObjectExpression', 'Identifier', 'Literal']);

/** The parts of acorn's parser its types leave out. */
interface Internals {
  input: string;
  pos: number;
  start: number;
  startLoc: unknown;
  type: TokenType & { binop: number | null };
  value: unknown;
  lastTokEnd: number;
  strict: boolean;
  inAsync: boolean;
  inGenerator: boolean;
  finishNode(node: Node, type: string): Node;
  finishNodeAt(node: Node, type: string, pos: number, loc: unknown): Node;
  parseFunctionBody(node: { body: { type: string; body: unknown[] } }, isArrow: boolean, isMethod: boolean, forInit: unknown): void;
  next(): void;
  parseStatement(context: unknown, topLevel: unknown, exports: unknown): Node;
  parseMaybeUnary(errors: unknown, sawUnary: unknown, incDec: unknown, forInit: unknown): Node;
  parseExprOp(left: Node, leftStart: number, leftLoc: unknown, minPrec: number, forInit: unknown): Node;
  buildBinary(start: number, loc: unknown, left: Node, right: Node, operator: unknown, logical: boolean): Node;
  currentScope(): Record<(typeof DECLARED)[number], string[]>;
  declareName(name: string, kind: number, pos: number): void;
}

/**
 * The ways to nest code. Running out of stack in one can end the whole process, because V8 may have to compile a pattern
 * with what is left. So code that leaves less than a part of it counts as not read.
 */
const NESTING = ['parseClass', 'parseNew', 'parseBindingAtom', 'regexp_disjunction', 'regexp_classSetExpression'];
/** A call with this many arguments needs a part of the stack, 72 KB of the 984 V8 gives, and throws when it is not there. */
const PART = new Array<number>(9000).fill(0);
const needsStack = (): void => {};
/** Levels between looks at the stack, and the first level to look from. Code people write seldom goes that deep. */
const LOOK_EVERY = 8;
const LOOK_FROM = 160;
/** `a ? 1 : b ? 2 : c` and `a = b = c` nest too, without a level counted, so every so many values bring a look as well. */
const LOOK_EVERY_VALUES = 64;
let depth = 0;
let values = 0;

function look(): void {
  Reflect.apply(needsStack, null, PART);
}

function deeper(): void {
  if (++depth >= LOOK_FROM && depth % LOOK_EVERY === 0) look();
}

const DECLARED = ['var', 'lexical', 'functions'] as const;
/** Fewer names than this are quicker to look through than to remember. */
const MANY_NAMES = 200;

/** The names declared in one scope. The parser looks for each new one among them all, which takes minutes for 500,000. */
class Names extends Array<string> {
  private readonly known = new Set<string>();

  override push(name: string): number {
    this.known.add(name);
    return super.push(name);
  }

  /** The parser only asks whether it is there. */
  override indexOf(name: string): number {
    return this.known.has(name) ? 0 : -1;
  }
}

let reader: Reader;
let clean: CleanBodies;
/** Null when every function has to be parsed. */
let quiet: QuietBlocks | null;

function visited(node: Node): Node {
  if (WANTED.has(node.type)) reader.visit(node as AnyNode);
  return node;
}

const ReadingParser = Parser.extend((Base) => {
  const base = Base.prototype as unknown as Internals;
  class Reading extends Base {
    finishNode(node: Node, type: string): Node {
      return visited(base.finishNode.call(this, node, type));
    }
    finishNodeAt(node: Node, type: string, pos: number, loc: unknown): Node {
      return visited(base.finishNodeAt.call(this, node, type, pos, loc));
    }

    declareName(name: string, kind: number, pos: number): void {
      const scope = (this as unknown as Internals).currentScope();
      for (const list of DECLARED) {
        if (scope[list].length < MANY_NAMES || scope[list] instanceof Names) continue;
        const names = new Names();
        for (const known of scope[list]) names.push(known);
        scope[list] = names;
      }
      base.declareName.call(this, name, kind, pos);
    }

    // The busy ones are written out, so V8 can fold each into the parser's own and lose little stack to it.
    parseStatement(context: unknown, topLevel: unknown, exports: unknown): Node {
      deeper();
      const node = base.parseStatement.call(this, context, topLevel, exports);
      depth--;
      return node;
    }
    parseMaybeUnary(errors: unknown, sawUnary: unknown, incDec: unknown, forInit: unknown): Node {
      if (++values % LOOK_EVERY_VALUES === 0) look();
      deeper();
      const node = base.parseMaybeUnary.call(this, errors, sawUnary, incDec, forInit);
      depth--;
      return node;
    }

    /** The parser's own calls itself for each operator, so a text joined from some thousand pieces ran out of stack. */
    parseExprOp(left: Node, leftStart: number, leftLoc: unknown, minPrec: number, forInit: unknown): Node {
      const self = this as unknown as Internals;
      for (let node = left; ; ) {
        const { type } = self;
        if (type.binop === null || (forInit && type === tokTypes._in) || type.binop <= minPrec) return node;
        const coalesce = type === tokTypes.coalesce;
        const logical = type === tokTypes.logicalOR || type === tokTypes.logicalAND;
        const operator = self.value;
        self.next();
        const { start, startLoc } = self;
        // `??` binds like `&&` here, so mixing the two is noticed below.
        const right = self.parseExprOp(self.parseMaybeUnary(null, false, false, forInit), start, startLoc, coalesce ? ((tokTypes.logicalAND as Internals['type']).binop as number) : type.binop, forInit);
        node = self.buildBinary(leftStart, leftLoc, node, right, operator, logical || coalesce);
        if (coalesce ? self.type === tokTypes.logicalOR || self.type === tokTypes.logicalAND : logical && self.type === tokTypes.coalesce) throw new Error('Mixed ?? with || or &&');
      }
    }

    /** Skips a body no rule could match in. Bundles repeat the same functions, so one with the text of a clean one goes too. */
    parseFunctionBody(node: Parameters<Internals['parseFunctionBody']>[0], isArrow: boolean, isMethod: boolean, forInit: unknown): void {
      const self = this as unknown as Internals;
      const { input, start } = self;
      const parse = (): void => base.parseFunctionBody.call(this, node, isArrow, isMethod, forInit);
      if (input[start] !== '{') return parse();
      /** Carries on from the closing brace, as if the body were empty. */
      const skipTo = (end: number): void => {
        self.pos = end - 1;
        parse();
      };
      const quietEnd = quiet?.endOf(start) ?? -1;
      if (quietEnd > 0) return skipTo(quietEnd);

      // Whether a body talks to the network is only known when nothing in it was skipped.
      const key = `${quiet === null}${reader.createsScript}${self.strict}${self.inAsync}${self.inGenerator}${input.slice(start, start + START)}`;
      const known = clean.get(key) ?? [];
      const same = known.find((k) => input.startsWith(k.body, start));
      if (same) {
        reader.network ||= same.network;
        return skipTo(start + same.body.length);
      }

      const marks = reader.marks();
      const network = reader.network;
      reader.network = false;
      parse();
      const end = self.lastTokEnd;
      if (end - start >= MIN_BODY && reader.marks() === marks && known.length < MAX_SAME_START) {
        clean.set(key, [...known, { body: input.slice(start, end), network: reader.network }]);
      }
      reader.network ||= network;
      // Its nodes have been read, so the memory can go.
      node.body.body = [];
    }
  }
  const methods = Reading.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
  for (const name of NESTING) {
    const parse = methods[name] as (...args: unknown[]) => unknown;
    methods[name] = function (a, b, c) {
      deeper();
      const result = parse.call(this, a, b, c);
      depth--;
      return result;
    };
  }
  // The parser's own looks at the error with a pattern, while the stack is still full.
  methods.catchStackOverflow = (run) => (run as () => unknown)();
  return Reading;
});

const OPTIONS: Options = { ecmaVersion: 'latest', allowHashBang: true, allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true };

/**
 * The reader that read the whole script, or null when the source is not a script. `where` lists the places a rule could
 * match, and functions with none are skipped.
 */
export function readScript<R extends Reader>(source: string, makeReader: () => R, bodies: CleanBodies, where: Places | null): R | null {
  clean = bodies;
  // A script that fails with functions skipped is read once more in full.
  for (const blocks of where ? [new QuietBlocks(source, where), null] : [null]) {
    for (const sourceType of ['module', 'script'] as const) {
      const fresh = makeReader();
      reader = fresh;
      quiet = blocks;
      depth = 0;
      values = 0;
      try {
        ReadingParser.parse(source, { ...OPTIONS, sourceType });
        return fresh;
      } catch {
        // Try the other source type.
      }
    }
  }
  return null;
}
