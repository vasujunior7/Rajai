import type { z } from 'zod';
import { ApiError } from './http';

/** Parses a request body with a contract schema, or throws 400 VALIDATION_FAILED naming each bad field. */
export function validate<T extends z.ZodType>(schema: T, body: unknown): z.output<T> {
  const result = schema.safeParse(body ?? {});
  if (result.success) return result.data;
  const fields: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = issue.path.map(String).join('.') || 'body';
    fields[key] ??= issue.message;
  }
  throw new ApiError('VALIDATION_FAILED', { fields });
}
