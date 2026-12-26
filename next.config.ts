import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import type { NextConfig } from 'next';
import { RETIRE_URL } from './src/lib/engine/libs';
import { MALEXT_URL } from './src/lib/engine/lists';

const dev = process.env.NODE_ENV === 'development';

// The Privacy page tells people about this limit: pages may contact only this site and the two public lists. Next puts
// small scripts in its static pages, so inline scripts have to be allowed.
const POLICY = [
  "default-src 'self'",
  `connect-src 'self' ${RETIRE_URL} ${MALEXT_URL}`,
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

/** A print of the code that reads packages. Kept readings are filed under it, so a change to that code starts afresh. */
function enginePrint(): string {
  const folder = 'src/lib/engine';
  const files = readdirSync(folder).filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts')).sort().map((name) => `${folder}/${name}`);
  const hash = createHash('sha256');
  for (const file of [...files, 'node_modules/acorn/package.json', 'node_modules/fflate/package.json']) hash.update(`${file}\n`).update(readFileSync(file));
  return hash.digest('hex').slice(0, 16);
}

const nextConfig: NextConfig = {
  env: { ENGINE_PRINT: dev ? '' : enginePrint() },
  poweredByHeader: false,
  // Keeps `next dev` from adding upgrade instructions to AGENTS.md.
  experimental: { agentUpgrade: false },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'Content-Security-Policy', value: POLICY },
          // The address of a check names the extension, and requests that follow would repeat it.
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
        ],
      },
    ];
  },
  // The library was a page of its own, and before that it was List and Export. The home page shows it now.
  async redirects() {
    return [
      { source: '/library', destination: '/', permanent: false },
      { source: '/list', destination: '/', permanent: true },
      { source: '/export', destination: '/', permanent: true },
    ];
  },
};

export default nextConfig;
