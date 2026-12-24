'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState, type ComponentProps } from 'react';
import { onFirstInteraction } from '@/lib/firstInteraction';

const PromotionalPopup = dynamic(() => import('@/components/PromotionalPopup'), { ssr: false });

/** The flyer only appears after engagement, so its code is not part of the first load. */
export default function DeferredPopup(props: ComponentProps<typeof PromotionalPopup>) {
  const [engaged, setEngaged] = useState(false);
  useEffect(() => onFirstInteraction(() => setEngaged(true)), []);
  return engaged ? <PromotionalPopup {...props} /> : null;
}
