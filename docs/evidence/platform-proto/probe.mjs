// Prototype probe. Reads API_URL, WEB_URL, ID_TOKEN and ACCESS_TOKEN from the environment.
// Prints one line per check. Never prints a token.

const { API_URL, WEB_URL, ID_TOKEN, ACCESS_TOKEN } = process.env;
if (!API_URL || !ID_TOKEN || !ACCESS_TOKEN) {
  console.error('missing API_URL, ID_TOKEN or ACCESS_TOKEN');
  process.exit(2);
}

const results = [];
const record = (name, pass, detail) => {
  results.push({ name, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  ${detail}`);
};

const call = async (path, init = {}) => {
  const started = performance.now();
  const res = await fetch(`${API_URL}${path}`, init);
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch { body = text; }
  return { status: res.status, body, headers: res.headers, ms: performance.now() - started };
};

const bearer = (token) => ({ headers: { authorization: `Bearer ${token}` } });

// 1. open health route
{
  const r = await call('/health');
  record('health is open', r.status === 200 && r.body?.ok === true, `status=${r.status} body=${JSON.stringify(r.body)}`);
}

// 2. no token on a v1 route
{
  const r = await call('/v1/jobs');
  record('v1 without a token is 401', r.status === 401, `status=${r.status} body=${JSON.stringify(r.body)}`);
}

// 3 and 4. route precedence between the two greedy routes
{
  const api = await call('/v1/jobs', bearer(ID_TOKEN));
  record('v1/jobs reaches api', api.status === 501 && String(api.body?.error?.message).startsWith('api:'), `status=${api.status} message=${api.body?.error?.message}`);
  const assist = await call('/v1/assist/weather', bearer(ID_TOKEN));
  record('v1/assist/weather reaches assist', assist.status === 501 && String(assist.body?.error?.message).startsWith('assist:'), `status=${assist.status} message=${assist.body?.error?.message}`);
  const post = (path) => call(path, { method: 'POST', headers: { authorization: `Bearer ${ID_TOKEN}`, 'content-type': 'application/json' }, body: '{}' });
  const apiPost = await post('/v1/jobs');
  record('POST v1/jobs reaches api', apiPost.status === 501 && String(apiPost.body?.error?.message).startsWith('api:'), `status=${apiPost.status} message=${apiPost.body?.error?.message}`);
  const assistPost = await post('/v1/assist/parse');
  record('POST v1/assist/parse reaches assist', assistPost.status === 501 && String(assistPost.body?.error?.message).startsWith('assist:'), `status=${assistPost.status} message=${assistPost.body?.error?.message}`);
  const del = await call('/v1/jobs', { method: 'DELETE', headers: { authorization: `Bearer ${ID_TOKEN}` } });
  console.log(`INFO  DELETE /v1/jobs (no such route): status=${del.status} body=${JSON.stringify(del.body)}`);
  const edge = await call('/v1/assist', bearer(ID_TOKEN));
  console.log(`INFO  bare /v1/assist goes to: status=${edge.status} message=${edge.body?.error?.message ?? JSON.stringify(edge.body)}`);
}

// 5. which claims arrive with each token type
{
  const id = await call('/v1/proto/claims', bearer(ID_TOKEN));
  record('ID token carries sub, email, name', id.status === 200 && id.body.hasSub && id.body.hasEmail && id.body.hasName, `status=${id.status} tokenUse=${id.body?.tokenUse} keys=${JSON.stringify(id.body?.claimKeys)}`);
  const access = await call('/v1/proto/claims', bearer(ACCESS_TOKEN));
  console.log(`INFO  access token on the same route: status=${access.status} tokenUse=${access.body?.tokenUse} hasEmail=${access.body?.hasEmail} hasName=${access.body?.hasName} keys=${JSON.stringify(access.body?.claimKeys)}`);
  const raw = await call('/v1/proto/claims', { headers: { authorization: ID_TOKEN } });
  console.log(`INFO  ID token without the Bearer prefix: status=${raw.status}`);
  const junk = await call('/v1/proto/claims', bearer('not-a-token'));
  record('a junk token is 401', junk.status === 401, `status=${junk.status}`);
}

// 6. CORS preflight and CORS headers on real answers
{
  const preflight = async (origin) => call('/v1/jobs', {
    method: 'OPTIONS',
    headers: {
      origin,
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'authorization,content-type',
    },
  });
  for (const origin of ['http://localhost:5173', WEB_URL].filter(Boolean)) {
    const r = await preflight(origin);
    record(`preflight from ${origin}`, r.status >= 200 && r.status < 300 && r.headers.get('access-control-allow-origin') === origin,
      `status=${r.status} allow-origin=${r.headers.get('access-control-allow-origin')} allow-methods=${r.headers.get('access-control-allow-methods')} allow-headers=${r.headers.get('access-control-allow-headers')}`);
  }
  const bad = await preflight('https://evil.example');
  record('preflight from an unknown origin gets no allow-origin', bad.headers.get('access-control-allow-origin') === null, `status=${bad.status} allow-origin=${bad.headers.get('access-control-allow-origin')}`);

  const unauth = await call('/v1/jobs', { headers: { origin: 'http://localhost:5173' } });
  record('a 401 still carries the CORS header', unauth.status === 401 && unauth.headers.get('access-control-allow-origin') === 'http://localhost:5173', `status=${unauth.status} allow-origin=${unauth.headers.get('access-control-allow-origin')}`);
  const authed = await call('/v1/jobs', { headers: { origin: 'http://localhost:5173', authorization: `Bearer ${ID_TOKEN}` } });
  record('a Lambda answer carries the CORS header', authed.headers.get('access-control-allow-origin') === 'http://localhost:5173', `status=${authed.status} allow-origin=${authed.headers.get('access-control-allow-origin')}`);
}

// 7. the IAM condition on the assist function
{
  const r = await call('/v1/assist/proto/keys', bearer(ID_TOKEN));
  record('assist may write WEATHER# and not JOB#', r.body?.['WEATHER#proto'] === 'written' && r.body?.['JOB#proto'] === 'AccessDeniedException', `status=${r.status} body=${JSON.stringify(r.body)}`);
}

// 8. speed from this machine
{
  const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
  const run = async (label, path, init) => {
    const times = [];
    for (let i = 0; i < 20; i += 1) {
      const r = await call(path, init);
      times.push(Math.round(r.ms));
    }
    const sorted = [...times].sort((a, b) => a - b);
    console.log(`PERF  ${label}: n=20 min=${sorted[0]} p50=${pct(sorted, 50)} p95=${pct(sorted, 95)} max=${sorted[19]} first=${times[0]} ms`);
  };
  await run('GET /health (no authorizer)', '/health');
  await run('GET /v1/jobs (authorizer, then Lambda)', '/v1/jobs', bearer(ID_TOKEN));
  await run('GET /v1/assist/weather (authorizer, then Lambda)', '/v1/assist/weather', bearer(ID_TOKEN));
}

// 9. the hosted page, if a deployment exists
if (WEB_URL) {
  for (const path of ['/', '/jobs/abc', '/assets/app.js']) {
    const res = await fetch(`${WEB_URL}${path}`);
    const text = await res.text();
    console.log(`INFO  web ${path}: status=${res.status} type=${res.headers.get('content-type')} marker=${text.includes('oddjobs-proto-marker')}`);
  }
}

const failed = results.filter((r) => !r.pass).length;
console.log(`SUMMARY  ${results.length - failed} of ${results.length} checks passed`);
process.exit(failed);
