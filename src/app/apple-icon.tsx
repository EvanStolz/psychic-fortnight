import { ImageResponse } from 'next/og';
import { dogImage } from '@/lib/dog';

export const size = { width: 180, height: 180 };
export const contentType = 'image/png';

export default function AppleIcon() {
  // eslint-disable-next-line @next/next/no-img-element -- drawn into a PNG, not shown on a page.
  return new ImageResponse(<img src={dogImage({ background: '#15171a', margin: 0.14 })} alt="" width={180} height={180} />, size);
}
