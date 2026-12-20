// POST /v1/assist/parse: one sentence in, a job draft out, with a note when the text asks for a
// refused item. A refused text still gets 200 and its draft, so the post form can show both.
import { ParseInput, type JobDraft } from '@oddjobs/contracts';
import { checkPolicy, type PolicyCategory } from '@oddjobs/policy';
import { HttpError } from './http';
import type { ModelPort } from './rule-model';

export type ParseDeps = { model: ModelPort };
export type ParseAnswer = { draft: JobDraft; blocked?: { category: PolicyCategory; matched: string } };

/** The JSON value of a request body. Throws 400 `VALIDATION_FAILED` for a body that is not JSON. */
export function jsonBody(event: { body?: string | undefined; isBase64Encoded: boolean }): unknown {
  // API Gateway sends a body as base64 when the content type is not a text type.
  const raw = event.isBase64Encoded ? Buffer.from(event.body ?? '', 'base64').toString('utf8') : event.body;
  try {
    return JSON.parse(raw ?? '');
  } catch {
    throw new HttpError(400, 'VALIDATION_FAILED', 'Send a JSON body with a text.');
  }
}

/**
 * Validates the body, asks the model for a draft and checks the text against the policy.
 * Throws 400 `VALIDATION_FAILED` with `fields.text` for a body that holds no text of 1 to 280 characters.
 */
export async function parseRoute(deps: ParseDeps, body: unknown, now: Date): Promise<ParseAnswer> {
  const input = ParseInput.safeParse(body);
  if (!input.success) {
    const tooLong = input.error.issues.some((issue) => issue.code === 'too_big');
    throw new HttpError(400, 'VALIDATION_FAILED', 'Write what you need in 1 to 280 characters.', {
      fields: { text: tooLong ? 'Must be 280 characters or fewer' : 'Required' },
    });
  }
  const { text } = input.data;

  const draft = await deps.model.draft(text, now);
  const policy = checkPolicy(text);
  if (policy.allowed) return { draft };
  return { draft, blocked: { category: policy.category, matched: policy.matched } };
}
