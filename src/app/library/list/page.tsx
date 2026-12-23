import type { Metadata } from 'next';
import { ListCheck } from '@/components/ListCheck';

export const metadata: Metadata = { title: 'Check a list' };

export default function ListPage() {
  return <ListCheck />;
}
