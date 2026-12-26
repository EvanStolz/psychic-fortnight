// Every line our server logs. Vercel files each one with the request it came from, so none may say which extension was asked
// about. Lint keeps `console` out of the rest of the code.

/** Where our code failed. Never the message, which can quote the package or its ID. */
export function logError(e: unknown): void {
  if (!(e instanceof Error)) return write('Unexpected error');
  const place = /^\s+at .*:\d+:\d+\)?$/m.exec((e.stack ?? '').replace(e.message, ''))?.[0].trim();
  write(`Unexpected ${e.name} ${place ?? 'at an unknown place'}`);
}

/** A public list that did not load. It is the same list whoever asked, so the reason is safe to say. */
export function logFeed(name: string, e: unknown): void {
  write(`Feed ${name} failed to load: ${e instanceof Error ? e.message : 'unknown error'}`);
}

function write(line: string): void {
  // eslint-disable-next-line no-console
  console.error(line);
}
