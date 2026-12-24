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
}

let reader: Reader;
let clean: CleanBodies;
/** Null when every function has to be parsed. */
let quiet: QuietBlocks | null;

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

    /** Skips a body no rule could match in. Bundles repeat the same functions, so one with the text of a clean one goes too. */
    parseFunctionBody(node: Parameters<Internals['parseFunctionBody']>[0], isArrow: boolean, isMethod: boolean, forInit: unknown): void {
      const self = this as unknown as Internals;
      const { input, start } = self;
      if (input[start] !== '{') return base.parseFunctionBody.call(this, node, isArrow, isMethod, forInit);

      const quietEnd = quiet?.endOf(start) ?? -1;
      if (quietEnd > 0) {
        // Carry on from the closing brace, as if the body were empty.
        self.pos = quietEnd - 1;
        return base.parseFunctionBody.call(this, node, isArrow, isMethod, forInit);
      }

      // Whether a body talks to the network is only known when nothing in it was skipped.
      const key = `${quiet === null}${reader.createsScript}${self.strict}${self.inAsync}${self.inGenerator}${input.slice(start, start + START)}`;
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
