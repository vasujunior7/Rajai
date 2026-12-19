// Cognito pre-sign-up trigger. A campus is the domain of the email address,
// so this is the one place that decides who may join one.

const DEFAULT_SMOKE_DOMAIN = 'smoke.oddjobs.test';

// Cognito appends a full stop to the message, so this text has none.
const REFUSAL = 'Use your college email address to sign up';

export interface DomainConfig {
  domains: string[];
  smokeDomain: string;
}

// The parts of the Cognito event that the trigger reads. The event goes back
// to Cognito unchanged, so every other key is kept.
export interface PreSignUpEvent {
  triggerSource?: string;
  request?: { userAttributes?: Record<string, string | undefined> };
  [key: string]: unknown;
}

export interface TriggerContext {
  awsRequestId?: string;
}

const normalise = (domain: string): string => domain.trim().toLowerCase();

export function isAllowed(email: string, triggerSource: string, cfg: DomainConfig): boolean {
  // The domain is the text after the last "@". It is not trimmed, so an
  // address with a space around it matches no domain.
  const at = email.lastIndexOf('@');
  if (at < 1 || at === email.length - 1) return false;
  const domain = email.slice(at + 1).toLowerCase();

  // The smoke domain belongs to the seeded users. It never signs up in public,
  // also when someone lists it among the allowed domains.
  const smokeDomain = normalise(cfg.smokeDomain);
  if (smokeDomain !== '' && domain === smokeDomain) {
    return triggerSource === 'PreSignUp_AdminCreateUser';
  }

  return cfg.domains.some((listed) => {
    const allowed = normalise(listed);
    return allowed !== '' && allowed === domain;
  });
}

function readConfig(): DomainConfig {
  return {
    domains: (process.env.ALLOWED_EMAIL_DOMAINS ?? '').split(',').map(normalise).filter((d) => d !== ''),
    smokeDomain: normalise(process.env.SMOKE_EMAIL_DOMAIN ?? '') || DEFAULT_SMOKE_DOMAIN,
  };
}

export const handler = async (event: PreSignUpEvent, context: TriggerContext): Promise<PreSignUpEvent> => {
  const triggerSource = event.triggerSource ?? 'unknown';
  const email = event.request?.userAttributes?.email ?? '';
  const domainAllowed = isAllowed(email, triggerSource, readConfig());

  // One line per event. It holds the verdict and never the address.
  process.stdout.write(
    `${JSON.stringify({
      event: 'auth.presignup',
      triggerSource,
      domainAllowed,
      requestId: context.awsRequestId ?? 'unknown',
      stage: process.env.STAGE ?? 'unknown',
    })}\n`,
  );

  if (!domainAllowed) throw new Error(REFUSAL);
  return event;
};
