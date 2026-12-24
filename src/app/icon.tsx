import { ImageResponse } from 'next/og';
import { dogImage } from '@/lib/dog';

export const size = { width: 64, height: 64 };
export const contentType = 'image/png';

export default function Icon() {
  return new ImageResponse(<img src={dogImage({ background: '#1b1b1b', margin: 0.05 })} alt="" width={64} height={64} style={{ borderRadius: 6 }} />, size);
}
