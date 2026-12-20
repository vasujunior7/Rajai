// One JSON line per event (docs/PLAN.md section 5.9). Every line carries requestId and stage.
// Never pass tokens, emails, names, handoff codes, job text or exact drop-off places in fields.
export function log(event: string, fields: Record<string, unknown>): void {
  const { requestId, ...rest } = fields;
  console.log(
    JSON.stringify({
      event,
      ...rest,
      requestId: requestId ?? 'unknown',
      stage: process.env.STAGE ?? 'unknown',
    }),
  );
}
