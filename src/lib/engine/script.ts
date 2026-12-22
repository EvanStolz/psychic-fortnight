// Parses a script and hands each node to the rules as it is completed, so nothing has to be walked or kept afterwards.

import type { AnyNode, Node, Options } from 'acorn';
import { Parser } from 'acorn';

/** What reads the nodes of one script. */
export interface Reader {
  visit(node: AnyNode): void;
  /** Rises each time something in the script matters to a rule. */
  marks(): number;
  /** Whether the script talks to the network. */
  network: boolean;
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
}

let reader: Reader;
let clean: CleanBodies;

const ReadingParser = Parser.extend((Base) => {
  const base = Base.prototype as unknown as Internals;
  class Reading extends Base {
    finishNode(node: Node, type: string): Node {
      const done = base.finishNode.call(this, node, type);
      if (WANTED.has(type)) reader.visit(done as AnyNode);
      return done;
    }
    finishNodeAt(node: Node, type: string, pos: number, loc: unknown): Node {
      const done = base.finishNodeAt.call(this, node, type, pos, loc);
      if (WANTED.has(type)) reader.visit(done as AnyNode);
      return done;
    }

    /** Bundles repeat the same library functions, so a body with the same text as a clean one is skipped. */
    parseFunctionBody(node: Parameters<Internals['parseFunctionBody']>[0], isArrow: boolean, isMethod: boolean, forInit: unknown): void {
      const self = this as unknown as Internals;
      const { input, start } = self;
      if (input[start] !== '{') return base.parseFunctionBody.call(this, node, isArrow, isMethod, forInit);

      const key = `${self.strict}${self.inAsync}${self.inGenerator}${input.slice(start, start + START)}`;
      const known = clean.get(key);
      const same = known?.find((k) => input.startsWith(k.body, start));
      if (same) {
        // Carry on from the closing brace, as if the body were empty.
        self.pos = start + same.body.length - 1;
        reader.network ||= same.network;
        return base.parseFunctionBody.call(this, node, isArrow, isMethod, forInit);
      }

      const marks = reader.marks();
      const network = reader.network;
      reader.network = false;
      base.parseFunctionBody.call(this, node, isArrow, isMethod, forInit);
      const end = self.lastTokEnd;
      if (end - start >= MIN_BODY && reader.marks() === marks && (known?.length ?? 0) < MAX_SAME_START) {
        const entry = { body: input.slice(start, end), network: reader.network };
        if (known) known.push(entry);
        else clean.set(key, [entry]);
      }
      reader.network ||= network;
      // Its nodes have been read, so the memory can go.
      node.body.body = [];
    }
  }
  return Reading;
});

const OPTIONS: Options = { ecmaVersion: 'latest', allowHashBang: true, allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true };

/** The reader that read the whole script, or null when the source is not a script. */
export function readScript<R extends Reader>(source: string, makeReader: () => R, bodies: CleanBodies): R | null {
  for (const sourceType of ['module', 'script'] as const) {
    const fresh = makeReader();
    reader = fresh;
    clean = bodies;
    try {
      ReadingParser.parse(source, { ...OPTIONS, sourceType });
      return fresh;
    } catch {
      // Try the other source type.
    }
  }
  return null;
}
