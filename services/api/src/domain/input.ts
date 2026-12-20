import type { z } from 'zod';
import { ApiError } from '../http';

/**
 * A request body or query read through a schema of the contract. A value that does not fit is the
 * 400 of section 5.5: `fields` names each wrong field by its path, or `body` for the whole value,
 * with the first message of the schema for it.
 */
export function readInput<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const fields: Record<string, string> = {};
  for (const issue of result.error.issues) fields[issue.path.join('.') || 'body'] ??= issue.message;
  throw new ApiError('VALIDATION_FAILED', { fields });
}
