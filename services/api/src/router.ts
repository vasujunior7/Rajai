// Every route in section 5.4 that this function serves. /v1/assist/* belongs to the assist function.
export type RouteKey =
  | 'health'
  | 'postJob'
  | 'feed'
  | 'mine'
  | 'getJob'
  | 'claim'
  | 'makeOffer'
  | 'counter'
  | 'accept'
  | 'decline'
  | 'withdraw'
  | 'pickup'
  | 'handoff'
  | 'release'
  | 'cancel'
  | 'rate'
  | 'today';

export interface RouteMatch {
  key: RouteKey;
  params: Record<string, string>;
}

const SEG = '([^/]+)';
const JOB = `^/v1/jobs/${SEG}`;
const OFFER = `${JOB}/offers/${SEG}`;

const ROUTES: ReadonlyArray<{ method: string; pattern: RegExp; key: RouteKey; params: readonly string[] }> = [
  { method: 'GET', pattern: /^\/health$/, key: 'health', params: [] },
  { method: 'POST', pattern: /^\/v1\/jobs$/, key: 'postJob', params: [] },
  { method: 'GET', pattern: /^\/v1\/jobs$/, key: 'feed', params: [] },
  // Before getJob, so "mine" is never read as a job id.
  { method: 'GET', pattern: /^\/v1\/jobs\/mine$/, key: 'mine', params: [] },
  { method: 'GET', pattern: /^\/v1\/board\/today$/, key: 'today', params: [] },
  { method: 'GET', pattern: new RegExp(`${JOB}$`), key: 'getJob', params: ['jobId'] },
  { method: 'POST', pattern: new RegExp(`${JOB}/claim$`), key: 'claim', params: ['jobId'] },
  { method: 'POST', pattern: new RegExp(`${JOB}/offers$`), key: 'makeOffer', params: ['jobId'] },
  { method: 'POST', pattern: new RegExp(`${OFFER}/counter$`), key: 'counter', params: ['jobId', 'runnerId'] },
  { method: 'POST', pattern: new RegExp(`${OFFER}/accept$`), key: 'accept', params: ['jobId', 'runnerId'] },
  { method: 'POST', pattern: new RegExp(`${OFFER}/decline$`), key: 'decline', params: ['jobId', 'runnerId'] },
  { method: 'POST', pattern: new RegExp(`${OFFER}/withdraw$`), key: 'withdraw', params: ['jobId', 'runnerId'] },
  { method: 'POST', pattern: new RegExp(`${JOB}/pickup$`), key: 'pickup', params: ['jobId'] },
  { method: 'POST', pattern: new RegExp(`${JOB}/handoff$`), key: 'handoff', params: ['jobId'] },
  { method: 'POST', pattern: new RegExp(`${JOB}/release$`), key: 'release', params: ['jobId'] },
  { method: 'POST', pattern: new RegExp(`${JOB}/cancel$`), key: 'cancel', params: ['jobId'] },
  { method: 'POST', pattern: new RegExp(`${JOB}/rate$`), key: 'rate', params: ['jobId'] },
];

export function matchRoute(method: string, path: string): RouteMatch | undefined {
  for (const route of ROUTES) {
    if (route.method !== method) continue;
    const m = route.pattern.exec(path);
    if (!m) continue;
    const params: Record<string, string> = {};
    try {
      route.params.forEach((name, i) => {
        params[name] = decodeURIComponent(m[i + 1] ?? '');
      });
    } catch {
      return undefined; // a malformed percent escape
    }
    return { key: route.key, params };
  }
  return undefined;
}
