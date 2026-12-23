// Reads a check's answer as it arrives: first a report without the code, then the full one.

import type { Report } from '@/lib/engine/types';

export function isReport(v: unknown): v is Report {
  return typeof v === 'object' && v !== null && 'axes' in v && 'hardFails' in v;
}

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
  if (body) {
    try {
      for await (const value of jsonLines(body)) {
        if (!isReport(value)) said = value;
        else {
          show(value);
          if (!value.pending) return null;
        }
      }
    } catch (e) {
      // The server cuts the answer off after giving its reason.
      if (said === null) throw e;
    }
  }
  return { said };
}
