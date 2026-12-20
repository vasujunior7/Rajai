// The only file that touches a socket. It reads a request, asks `respond`, writes the answer and one log line.
import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { STAGE } from './handle';
import { errorBody, type Answer } from './http';
import { newWorld, respond, type World } from './world';

export type MockOptions = {
  /** Takes each log line. The default prints it. */
  log?: (line: string) => void;
  /** The real time. A test can pass its own. */
  now?: () => Date;
};

export const DEFAULT_PORT = 8787;

export function portFrom(env: { MOCK_PORT?: string | undefined }): number {
  return env.MOCK_PORT === undefined ? DEFAULT_PORT : Number(env.MOCK_PORT);
}

// A page of the web app in development or in a preview, on any port.
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

function corsHeaders(origin: string | undefined): Record<string, string> {
  if (origin === undefined || !LOCAL_ORIGIN.test(origin)) return { vary: 'Origin' };
  return {
    vary: 'Origin',
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'authorization, content-type',
    'access-control-max-age': '600',
  };
}

async function readBody(req: IncomingMessage): Promise<string | undefined> {
  req.setEncoding('utf8');
  let text = '';
  for await (const chunk of req) text += chunk;
  return text === '' ? undefined : text;
}

/** Where an error was thrown. The message is left out, because it can quote a request. */
function thrownAt(err: unknown): string {
  const frame = err instanceof Error ? err.stack?.split('\n').find((line) => /^\s+at /.test(line)) : undefined;
  return frame?.trim() ?? 'unknown';
}

async function answerTo(world: World, req: IncomingMessage, requestId: string, now: () => Date): Promise<Answer> {
  if (req.method === 'OPTIONS') return { status: 204, body: undefined, route: 'OPTIONS', events: [] };
  try {
    const url = new URL(req.url ?? '/', 'http://mock');
    return respond(
      world,
      {
        method: req.method ?? 'GET',
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        authorization: req.headers.authorization,
        body: await readBody(req),
        requestId,
      },
      now(),
    );
  } catch (err) {
    const errorName = err instanceof Error ? err.name : 'unknown';
    return {
      status: 500,
      body: errorBody('INTERNAL', requestId),
      route: 'other',
      events: [{ event: 'http.error', errorName, at: thrownAt(err) }],
    };
  }
}

async function serve(world: World, req: IncomingMessage, res: ServerResponse, options: Required<MockOptions>): Promise<void> {
  const started = performance.now();
  const requestId = randomUUID();
  const answer = await answerTo(world, req, requestId, options.now);

  const text = answer.body === undefined ? '' : JSON.stringify(answer.body);
  res.writeHead(answer.status, {
    ...corsHeaders(req.headers.origin),
    ...(text === '' ? {} : { 'content-type': 'application/json' }),
  });
  res.end(text);

  for (const event of answer.events) options.log(JSON.stringify({ ...event, requestId, stage: STAGE }));
  const ms = Math.round(performance.now() - started);
  options.log(JSON.stringify({ event: 'http.request', route: answer.route, status: answer.status, ms, requestId, stage: STAGE }));
}

/** A server that is not listening yet. Its state starts at the seed. */
export function createMockServer(options: MockOptions = {}): Server {
  const filled: Required<MockOptions> = {
    log: options.log ?? ((line) => console.log(line)),
    now: options.now ?? (() => new Date()),
  };
  const world = newWorld(filled.now());
  return createServer((req, res) => void serve(world, req, res, filled));
}
