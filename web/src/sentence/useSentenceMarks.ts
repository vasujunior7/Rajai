import { useEffect, useState } from 'react';

import type { PostValues } from '../post/check';

const MARK_MS = 6000;

export function useSentenceMarks() {
  const [marked, mark] = useState<Partial<PostValues>>({});

  useEffect(() => {
    if (Object.keys(marked).length === 0) return;
    const timer = setTimeout(() => mark({}), MARK_MS);
    return () => clearTimeout(timer);
  }, [marked]);

  return { marked, mark };
}
