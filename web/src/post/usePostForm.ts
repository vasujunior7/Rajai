import { useCallback, useState } from 'react';

import { BLANK, FIELDS_OF, type FieldErrors, type PostValues } from './check';

/**
 * The values of the form that posts a job. `fill` sets several fields at once,
 * and a field that changes loses what the API said about it.
 */
export function usePostForm(start: Partial<PostValues> = {}) {
  const [values, setValues] = useState<PostValues>(() => ({ ...BLANK, ...start }));
  const [refused, refuse] = useState<FieldErrors>({});

  const fill = useCallback((patch: Partial<PostValues>) => {
    setValues((before) => ({ ...before, ...patch }));
    refuse((before) => {
      const after = { ...before };
      for (const [key, fields] of Object.entries(FIELDS_OF)) {
        if (key in patch) for (const field of fields) delete after[field];
      }
      return after;
    });
  }, []);

  return { values, fill, refused, refuse };
}

export type PostFormState = ReturnType<typeof usePostForm>;
