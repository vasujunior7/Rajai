// Cognito pre-sign-up trigger. A campus is the domain of the email address,
// so this is the one place that decides who may join one.

const DEFAULT_SMOKE_DOMAIN = 'smoke.oddjobs.test';

// Cognito appends a full stop to the message, so these texts have none.
const COLLEGE_ONLY = 'Use your college email address to sign up';
const CANNOT_SIGN_UP = 'This email address cannot sign up here';

const SIGN_UP_SOURCES = ['PreSignUp_SignUp', 'PreSignUp_AdminCreateUser'];

// One label of a domain. Tested before the domain is lower-cased. The Kelvin
// sign lower-cases to "k", so a look-alike would otherwise match a listed
// domain.
const ASCII_LABEL = /^[A-Za-z0-9-]+$/;

export type SignUpMode = 'closed' | 'open';

export interface DomainConfig {
  domains: string[];
  smokeDomain: string;
  // Closed unless it is exactly 'open'.
  signUpMode?: SignUpMode;
}

// `listed` gets Cognito's code email. `smoke` is a seeded user. `guest` is any
// other address on an open stage.
export type Decision = { verdict: 'refused'; message: string } | { verdict: 'listed' | 'smoke' | 'guest' };

// The parts of the Cognito event that the trigger reads or sets. Every other
// key goes back to Cognito as it came.
export interface PreSignUpEvent {
  triggerSource?: string;
  request?: { userAttributes?: Record<string, string | undefined> };
  response?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface TriggerContext {
  awsRequestId?: string;
}

const normalise = (domain: string): string => domain.trim().toLowerCase();

const refused = (message: string): Decision => ({ verdict: 'refused', message });

// A domain has two labels or more, and no label is empty or has a hyphen at
// either end. "listed.example." equals no listed domain, so without this rule
// it would sign up as a guest on an open stage. Each label is read once, so
// the time grows with the length of the input and no faster.
function isDomain(written: string): boolean {
  const labels = written.split('.');
  return labels.length >= 2 && labels.every((label) => ASCII_LABEL.test(label) && !label.startsWith('-') && !label.endsWith('-'));
}

// The one verdict for a sign-up. The first rule that fits decides.
export function decide(email: string, triggerSource: string, cfg: DomainConfig): Decision {
  if (!SIGN_UP_SOURCES.includes(triggerSource)) return refused(CANNOT_SIGN_UP);

  // The domain is the text after the last "@". It is not trimmed, so an
  // address with a space around it is malformed.
  const at = email.lastIndexOf('@');
  const written = email.slice(at + 1);
  if (at < 1 || !isDomain(written)) return refused(CANNOT_SIGN_UP);
  const domain = written.toLowerCase();

  // The smoke domain belongs to the seeded users. It never signs up in public,
  // also when someone lists it among the allowed domains.
  if (domain === normalise(cfg.smokeDomain)) {
    return triggerSource === 'PreSignUp_AdminCreateUser' ? { verdict: 'smoke' } : refused(CANNOT_SIGN_UP);
  }

  if (cfg.domains.some((listed) => normalise(listed) === domain)) return { verdict: 'listed' };
  return cfg.signUpMode === 'open' ? { verdict: 'guest' } : refused(COLLEGE_ONLY);
}

export function isAllowed(email: string, triggerSource: string, cfg: DomainConfig): boolean {
  return decide(email, triggerSource, cfg).verdict !== 'refused';
}

function readConfig(): Required<DomainConfig> {
  return {
    domains: (process.env.ALLOWED_EMAIL_DOMAINS ?? '').split(',').map(normalise).filter((d) => d !== ''),
    smokeDomain: normalise(process.env.SMOKE_EMAIL_DOMAIN ?? '') || DEFAULT_SMOKE_DOMAIN,
    signUpMode: process.env.SIGN_UP_MODE === 'open' ? 'open' : 'closed',
  };
}

export const handler = async (event: PreSignUpEvent, context: TriggerContext): Promise<PreSignUpEvent> => {
  const triggerSource = event.triggerSource ?? 'unknown';
  const email = event.request?.userAttributes?.email ?? '';
  const cfg = readConfig();
  const decision = decide(email, triggerSource, cfg);

  // One line per event. It holds the verdict and never the address or its domain.
  process.stdout.write(
    `${JSON.stringify({
      event: 'auth.presignup',
      triggerSource,
      domainAllowed: decision.verdict !== 'refused',
      verdict: decision.verdict,
      signUpMode: cfg.signUpMode,
      requestId: context.awsRequestId ?? 'unknown',
      stage: process.env.STAGE ?? 'unknown',
    })}\n`,
  );

  if (decision.verdict === 'refused') throw new Error(decision.message);

  // A guest is confirmed at once and gets no code email. The pool's sender
  // has a daily cap for the whole project, and an open stage asks no proof of
  // the address. Nobody proved it, so autoVerifyEmail is never set. Cognito
  // ignores both flags for a user whom an admin creates.
  if (decision.verdict === 'guest' && triggerSource === 'PreSignUp_SignUp') {
    event.response = { ...event.response, autoConfirmUser: true };
  }
  return event;
};
