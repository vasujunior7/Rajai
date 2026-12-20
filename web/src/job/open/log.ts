import type { Action, ErrorCode } from '@oddjobs/contracts';

/**
 * The lines the page of an open job writes. They have the shape of the job
 * lines of the active panel, and as in `lib/log.ts` no field is free text.
 */
export type OpenLine =
  | { event: 'job.shown'; jobId: string; status: 'OPEN'; role: 'poster' | 'runner' }
  | { event: 'job.move'; jobId: string; move: Action; outcome: 'ok' | 'refused' | 'failed'; status?: number; code?: ErrorCode; requestId?: string }
  | { event: 'job.shared'; jobId: string; via: 'sheet' | 'whatsapp' };

export function openLog(line: OpenLine): void {
  console.info(JSON.stringify({ at: new Date().toISOString(), ...line }));
}
