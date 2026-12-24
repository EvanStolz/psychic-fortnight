// Parses the parts of a script a rule could match, and hands each node to the rules as it is completed, so nothing has to
// be walked or kept afterwards.

import type { AnyNode, Node, Options } from 'acorn';
import { Parser } from 'acorn';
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
  lastTokEnd: number;
  strict: boolean;
  inAsync: boolean;
  inGenerator: boolean;
  finishNode(node: Node, type: string): Node;
  finishNodeAt(node: Node, type: string, pos: number, loc: unknown): Node;
  parseFunctionBody(node: { body: { type: string; body: unknown[] } }, isArrow: boolean, isMethod: boolean, forInit: unknown): void;
  currentScope(): Record<(typeof DECLARED)[number], string[]>;
  declareName(name: string, kind: number, pos: number): void;
}

/**
 * The stack each way to nest code takes, in parts of `STACK`, which is about four fifths of what V8 gives. Running out can end
 * the whole process, because V8 may have to compile a pattern with what is left. So code nested deeper counts as not read.
 */
const COST = { parseExprOp: 1, parseMaybeAssign: 2, parseStatement: 3, parseNew: 3, parseBindingAtom: 4, regexp_disjunction: 4, regexp_classSetExpression: 3, parseClass: 6, parseMaybeUnary: 8 };
const STACK = 4000;
let used = 0;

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
  for (const [name, cost] of Object.entries(COST)) {
    const parse = methods[name] as (...args: unknown[]) => unknown;
    methods[name] = function (...args) {
      used += cost;
      if (used > STACK) throw new Error('Nested too deep');
      const result = parse.apply(this, args);
      used -= cost;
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
      used = 0;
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
