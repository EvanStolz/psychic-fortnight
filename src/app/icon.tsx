import { ImageResponse } from 'next/og';
import { dogImage } from '@/lib/dog';

export const size = { width: 64, height: 64 };
export const contentType = 'image/png';

export default function Icon() {
  // eslint-disable-next-line @next/next/no-img-element -- drawn into a PNG, not shown on a page.
  return new ImageResponse(<img src={dogImage({ background: '#15171a', margin: 0.05 })} alt="" width={64} height={64} style={{ borderRadius: 12 }} />, size);
}
