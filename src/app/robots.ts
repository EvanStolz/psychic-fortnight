import type { MetadataRoute } from 'next';

/** Search engines may read the pages, but not run checks: each one costs a download. */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: '*', allow: '/', disallow: ['/api/', '/*?q='] } };
}
