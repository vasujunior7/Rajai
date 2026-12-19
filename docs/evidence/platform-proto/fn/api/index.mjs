// Prototype only. Answers /health, echoes which token claims arrive, and 501 for the rest.
// It logs the same event two ways so the Logs Insights check can tell which form is queryable.

const json = (statusCode, body) => ({
  statusCode,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

export const handler = async (event) => {
  const started = Date.now();
  const route = event.rawPath;
  const requestId = event.requestContext?.requestId;
  let res;

  if (route === '/health') {
    res = json(200, { ok: true, stage: process.env.STAGE });
  } else if (route === '/v1/proto/claims') {
    const claims = event.requestContext?.authorizer?.jwt?.claims ?? {};
    res = json(200, {
      claimKeys: Object.keys(claims).sort(),
      hasSub: Boolean(claims.sub),
      hasEmail: Boolean(claims.email),
      hasName: Boolean(claims.name),
      tokenUse: claims.token_use,
    });
  } else {
    res = json(501, {
      error: { code: 'NOT_IMPLEMENTED', message: 'api: not implemented', requestId },
    });
  }

  const line = { event: 'http.request', requestId, stage: process.env.STAGE, route, status: res.statusCode, ms: Date.now() - started };
  process.stdout.write(JSON.stringify({ ...line, via: 'stdout' }) + '\n');
  console.log(JSON.stringify({ ...line, via: 'console' }));
  return res;
};
