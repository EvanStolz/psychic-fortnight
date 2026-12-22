import { ImageResponse } from 'next/og';
import { dogImage } from '@/lib/dog';
import { PITCH, SITE, TAGLINE } from '@/lib/site';

export const alt = `${SITE}: ${TAGLINE.toLowerCase()}`;
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function Preview() {
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', background: '#15171a', padding: '0 80px', gap: 64 }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- drawn into a PNG, not shown on a page. */}
        <img src={dogImage({ background: '#15171a', margin: 0 })} alt="" width={380} height={380} />
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
          <div style={{ fontSize: 30, color: '#9da2a8' }}>{SITE}</div>
          <div style={{ fontSize: 60, color: '#f4f3ee', marginTop: 12, lineHeight: 1.1 }}>{TAGLINE}</div>
          <div style={{ fontSize: 30, color: '#9da2a8', marginTop: 24, lineHeight: 1.4 }}>{PITCH}</div>
          <div style={{ fontSize: 26, color: '#8a8f96', marginTop: 32 }}>Chrome, Edge and Firefox</div>
        </div>
      </div>
    ),
    size,
  );
}
