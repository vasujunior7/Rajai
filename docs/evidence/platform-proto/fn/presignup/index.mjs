// Prototype only. Cognito pre-sign-up trigger: refuse any email outside the allowed domains.
// The log line carries the trigger source and the verdict, never the address.

export const handler = async (event) => {
  const allowed = (process.env.ALLOWED_EMAIL_DOMAINS ?? '')
    .split(',')
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
  const email = String(event.request?.userAttributes?.email ?? '').toLowerCase();
  const domain = email.slice(email.lastIndexOf('@') + 1);
  const domainAllowed = email.includes('@') && allowed.includes(domain);

  process.stdout.write(JSON.stringify({
    event: 'auth.presignup',
    triggerSource: event.triggerSource,
    domainAllowed,
  }) + '\n');

  if (!domainAllowed) {
    throw new Error('Use your college email address to sign up.');
  }
  return event;
};
