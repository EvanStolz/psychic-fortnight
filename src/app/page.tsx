import { Suspense } from 'react';
import { Check } from '@/components/Check';
import { Home } from '@/components/Home';

export default function CheckPage() {
  // The fallback is the real home page, so its words are in the HTML before any script runs.
  return (
    <Suspense fallback={<Home />}>
      <Check />
    </Suspense>
  );
}
