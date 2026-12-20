import { AsyncLocalStorage } from 'node:async_hooks';

// One JSON line per event (section 5.9). Never pass tokens, emails, names, handoff codes,
// job text or exact drop-off places in fields.
export type Write = (line: string) => void;
export type Log = (event: string, fields?: Record<string, unknown>) => void;

export const requestLog = new AsyncLocalStorage<Log>();

export function createLog(base: { requestId: string; stage: string }, write: Write): Log {
  return (event, fields = {}) => write(JSON.stringify({ event, ...fields, requestId: base.requestId, stage: base.stage }));
}
