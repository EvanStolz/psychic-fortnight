// Reads a check's answer as it arrives: first a report without the code, then the full one.

import { isRecord } from '@/lib/engine/helpers';
import type { Report } from '@/lib/engine/types';

const isReport = (v: unknown): v is Report => isRecord(v) && 'axes' in v && 'hardFails' in v;

/** The reason in a refusal from our server, if it gave one. */
export const errorIn = (body: unknown): string | null => (isRecord(body) && typeof body.error === 'string' ? body.error : null);

/** One JSON value per line. A refusal is a single value with no line ending. */
export async function* jsonLines(body: ReadableStream<Uint8Array>): AsyncGenerator<unknown> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      rest += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const lines = rest.split('\n');
      rest = done ? '' : (lines.pop() ?? '');
      for (const line of lines) if (line.trim()) yield JSON.parse(line);
      if (done) return;
    }
  } finally {
    reader.releaseLock();
  }
}

/** What is left when the code could not be read. The rest still stands, and Code says it was not analysed. */
export function withoutCode(early: Report): Report {
  const left = { ...early, axes: { ...early.axes, code: { ...early.axes.code, gaps: ['The code could not be read'] } } };
  delete left.pending;
  return left;
}

/** Calls `show` with each report. Returns null once the full one came, or else the last thing the server said. */
export async function readReports(body: ReadableStream<Uint8Array> | null, show: (report: Report) => void): Promise<{ said: unknown } | null> {
  let said: unknown = null;
  for await (const value of body ? jsonLines(body) : []) {
    if (!isReport(value)) {
      said = value;
      continue;
    }
    show(value);
    if (!value.pending) return null;
  }
  return { said };
}
