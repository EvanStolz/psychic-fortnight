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

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Keeps `next dev` from adding upgrade instructions to AGENTS.md.
  experimental: { agentUpgrade: false },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'Content-Security-Policy', value: POLICY },
          { key: 'Referrer-Policy', value: 'same-origin' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
        ],
      },
    ];
  },
  // List and Export became one Library page.
  async redirects() {
    return [
      { source: '/list', destination: '/library', permanent: true },
      { source: '/export', destination: '/library', permanent: true },
    ];
  },
};

export default nextConfig;
