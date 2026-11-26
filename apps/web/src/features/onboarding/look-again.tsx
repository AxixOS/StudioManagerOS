'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

/** How long the screen waits before it asks the server again while a website is being read. */
const LOOK_AGAIN_MILLISECONDS = 2000;

/**
 * The job reads a website in the background and writes what it finds into the
 * feed. While it works, this asks the server for the page again two seconds
 * after the last look, so each line appears when it was written and not
 * before. Each look arms the next one; when the run has ended, the looking ends.
 */
export function LookAgain({ active }: { active: boolean }) {
  const router = useRouter();
  const [looks, setLooks] = useState(0);
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => {
      router.refresh();
      setLooks((count) => count + 1);
    }, LOOK_AGAIN_MILLISECONDS);
    return () => {
      clearTimeout(timer);
    };
  }, [active, looks, router]);
  return null;
}
