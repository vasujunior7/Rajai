// The two assist routes, with the answer shapes of services/assist and no model and no network.
import { ParseInput, type JobDraft, type JobKind } from '@oddjobs/contracts';
import { checkPolicy } from '@oddjobs/policy';
import type { Point } from './geo';
import { jsonBody, ok, Refusal, type Ctx, type Result } from './http';
import { placeFromQuery, roundTo } from './place';

/** The default place of the mock stage: the example of section 5.8. The seed is laid out around it. */
export const DEFAULT_PLACE: Point = { lat: 28.61, lon: 77.21 };

function kindOf(text: string): JobKind {
  if (/\b(lend|borrow|spare)\b/i.test(text)) return 'BORROW';
  if (/\b(bring|get|fetch|buy|collect|pick\s?up|from)\b/i.test(text)) return 'FETCH';
  return 'OTHER';
}

/** A draft from one sentence, by a few patterns. It reads "from A to B", "for 20" and "in 30 minutes". */
function draftOf(text: string, now: Date): JobDraft {
  const what = text.split(/\s+(?:from|to|by|in\s+\d|for\s+\d)/i)[0] ?? text;
  const title = (what.length >= 3 ? what : text).slice(0, 80);
  const draft: JobDraft = { kind: kindOf(text), title: title.charAt(0).toUpperCase() + title.slice(1) };

  const route = /\bfrom\s+(.+?)\s+to\s+(.+?)(?=\s+(?:by|for|in)\b|$)/i.exec(text);
  if (route?.[1] !== undefined && route[2] !== undefined) {
    draft.pickup = route[1].slice(0, 60);
    draft.dropArea = route[2].slice(0, 40);
  }
  const price = Number(/(?:\bfor\s+|₹\s*|\brs\.?\s*)(\d{1,3})\b/i.exec(text)?.[1]);
  if (price <= 500) draft.listedPrice = price;
  const wait = /\bin\s+(\d{1,3})\s*(min|hour)/i.exec(text);
  if (wait?.[1] !== undefined) {
    const minutes = Number(wait[1]) * (wait[2]?.toLowerCase() === 'hour' ? 60 : 1);
    draft.deadline = new Date(now.getTime() + minutes * 60_000).toISOString();
  }
  return draft;
}

export function parse(ctx: Ctx): Result {
  const input = ParseInput.safeParse(jsonBody(ctx));
  if (!input.success) {
    const tooLong = input.error.issues.some((issue) => issue.code === 'too_big');
    throw new Refusal('VALIDATION_FAILED', { fields: { text: tooLong ? 'Must be 280 characters or fewer' : 'Required' } });
  }
  const { text } = input.data;

  // A refused text still gets 200 and its draft, so the post form can show both.
  const draft = draftOf(text, ctx.now);
  const policy = checkPolicy(text);
  if (policy.allowed) return ok({ draft });
  ctx.events.push({ event: 'policy.blocked', category: policy.category });
  return ok({ draft, blocked: { category: policy.category, matched: policy.matched } });
}

export function weather(ctx: Ctx): Result {
  const asked = placeFromQuery(ctx.req.query);
  if (asked.kind === 'invalid') throw new Refusal('VALIDATION_FAILED', { fields: asked.fields });
  const place = asked.kind === 'place' ? asked.place : DEFAULT_PLACE;

  // The mock has no weather service to lose, so one place stands for the day it is down.
  if (roundTo(place.lat, 1) === 0 && roundTo(place.lon, 1) === 0) throw new Refusal('UPSTREAM_DOWN');
  return ok({ tempC: 6, condition: 'Fog', coldTip: 10, at: ctx.now.toISOString() });
}
