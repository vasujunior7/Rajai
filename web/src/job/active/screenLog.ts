import type { ErrorCode, JobStatus } from '@oddjobs/contracts';

export type Move = 'pickup' | 'handoff' | 'release' | 'cancel';
export type Role = 'poster' | 'runner' | 'other';
export type MineTab = 'posted' | 'running' | 'offered';

/**
 * The lines that the job page and "My jobs" write at each change of state.
 * As in `lib/log.ts`, no field is free text, so a line cannot hold a name, a
 * place or a code.
 */
export type ScreenLine =
  | { event: 'job.shown'; jobId: string; status: JobStatus; role: Role }
  | {
      event: 'job.move';
      jobId: string;
      move: Move;
      outcome: 'ok' | 'refused' | 'failed' | 'busy' | 'late';
      status?: number;
      code?: ErrorCode;
      requestId?: string;
      triesLeft?: number;
    }
  | { event: 'job.rated'; jobId: string; role: 'poster' | 'runner' }
  | { event: 'mine.shown'; tab: MineTab; posted: number; running: number; offered: number; needsYou: number };

export function screenLog(line: ScreenLine): void {
  console.info(JSON.stringify({ at: new Date().toISOString(), ...line }));
}
