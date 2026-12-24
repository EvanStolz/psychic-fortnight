import { ImageResponse } from 'next/og';
import { dogImage } from '@/lib/dog';

export const size = { width: 180, height: 180 };
export const contentType = 'image/png';

export default function AppleIcon() {
  return new ImageResponse(<img src={dogImage({ background: '#1b1b1b', margin: 0.14 })} alt="" width={180} height={180} />, size);
}
