import { ErrorBody, JobResponse, OfferResponse, type ErrorCode, type Job, type Offer } from '@oddjobs/contracts';
import { expect } from 'vitest';
import type { z } from 'zod';
import { handle } from '../src/handle';
import type { Answer } from '../src/http';
import type { Persona } from '../src/personas';
import { emptyState, type State } from '../src/state';

/** 23:00 on a December night in India. */
export const NOW = new Date('2026-12-20T17:30:00.000Z');
export const minutesAfter = (from: Date, minutes: number) => new Date(from.getTime() + minutes * 60_000);

type Extra = { body?: unknown; rawBody?: string; query?: Record<string, string>; authorization?: string };

/** An empty mock with a clock that only a test moves. Every call goes through the pure function. */
export class Sim {
  state: State = emptyState();
  now = NOW;
  private calls = 0;

  call(method: string, path: string, as: Persona | undefined, extra: Extra = {}): Answer {
    this.calls += 1;
    return handle(
      {
        method,
        path,
        query: extra.query ?? {},
        authorization: extra.authorization ?? (as ? `Bearer ${as.token}` : undefined),
        body: extra.rawBody ?? (extra.body === undefined ? undefined : JSON.stringify(extra.body)),
        requestId: `req-${this.calls}`,
      },
      this.state,
      this.now,
    );
  }

  get(path: string, as: Persona | undefined, query?: Record<string, string>): Answer {
    return this.call('GET', path, as, query ? { query } : {});
  }

  post(path: string, as: Persona | undefined, body?: unknown): Answer {
    return this.call('POST', path, as, body === undefined ? {} : { body });
  }

  tick(minutes: number): void {
    this.now = minutesAfter(this.now, minutes);
  }

  draft(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      kind: 'FETCH',
      title: 'Milk from the campus parlour',
      details: 'One half-litre packet.',
      pickup: 'Campus parlour',
      dropArea: 'BH-3',
      dropExact: 'Room 214',
      listedPrice: 20,
      deadline: minutesAfter(this.now, 60).toISOString(),
      ...overrides,
    };
  }

  postJob(as: Persona, overrides: Record<string, unknown> = {}): Job {
    return parsed(this.post('/v1/jobs', as, this.draft(overrides)), 201, JobResponse).job;
  }

  offer(jobId: string, as: Persona, price = 30, note = ''): Offer {
    return parsed(this.post(`/v1/jobs/${jobId}/offers`, as, { price, note }), 201, OfferResponse).offer;
  }

  counter(jobId: string, runner: Persona, as: Persona, price: number, version: number): Answer {
    return this.post(`/v1/jobs/${jobId}/offers/${runner.sub}/counter`, as, { price, note: '', version });
  }

  /** The job as the mock stores it, with nothing hidden. */
  stored(jobId: string): Job {
    const job = this.state.jobs.get(jobId);
    if (job === undefined) throw new Error(`no stored job ${jobId}`);
    return job;
  }
}

/** A four-digit code that is not the given one. */
export const wrongCode = (code: string | undefined) => (code === '0000' ? '1111' : '0000');

/** Checks the status and returns the body as the contract's schema reads it. */
export function parsed<S extends z.ZodType>(answer: Answer, status: number, schema: S): z.infer<S> {
  expect(answer.status, JSON.stringify(answer.body)).toBe(status);
  return schema.parse(answer.body);
}

/** Checks the status, the shape of section 5.5 and the code, and returns the error. */
export function refused(answer: Answer, status: number, code: ErrorCode): z.infer<typeof ErrorBody>['error'] {
  expect(answer.status, JSON.stringify(answer.body)).toBe(status);
  const { error } = ErrorBody.parse(answer.body);
  expect(error.code).toBe(code);
  expect(error.requestId).toMatch(/^req-\d+$/);
  // Section 5.5: `fields` appears on 400 and `current` on 409.
  if (status === 400) expect(Object.keys(error.fields ?? {})).not.toEqual([]);
  if (status === 409) expect(Object.keys(error.current ?? {})).not.toEqual([]);
  return error;
}
