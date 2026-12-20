// Helpers that every script in scripts/ shares. Each one is pure.

// Nearest rank: the smallest value with at least p percent of the list at or below it.
export function percentile(values, p) {
  if (!Array.isArray(values) || values.length === 0) throw new Error('percentile: no values');
  if (!(p >= 0 && p <= 100)) throw new Error('percentile: p must be 0 to 100');
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[rank - 1];
}

// Reads the claims of a JWT. It does not verify the signature, so a caller may
// use the result to choose what to send next and never to decide who someone is.
export function decodeJwtPayload(token) {
  const parts = typeof token === 'string' ? token.split('.') : [];
  if (parts.length !== 3) throw new Error('decodeJwtPayload: a token has three parts');
  let claims;
  try {
    claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    throw new Error('decodeJwtPayload: the payload is not JSON');
  }
  if (claims === null || typeof claims !== 'object' || Array.isArray(claims)) {
    throw new Error('decodeJwtPayload: the payload is not an object');
  }
  return claims;
}

const URL_WITH_QUERY = /(https?:\/\/[^\s?#"'<>]+)\?[^\s"'<>]*/g;
const JWT = /eyJ[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]*){2,4}/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
const ACCOUNT = /\d{12,}/g;

// Makes a text safe to print. The query string goes first, because a signed URL
// keeps its signature there. A run of 12 or more digits is masked whole, so no
// part of an account id can show beside a longer number.
export function mask(text) {
  return String(text ?? '')
    .replace(URL_WITH_QUERY, '$1')
    .replace(JWT, '<token>')
    .replace(EMAIL, '<email>')
    .replace(ACCOUNT, '<acct>');
}

// The names of errors that a line may repeat: those of the language, those that
// the scripts give, and those of the AWS answers that the scripts act on.
const ERROR_NAMES = new Set([
  'Error', 'TypeError', 'RangeError', 'SyntaxError', 'ReferenceError', 'AbortError', 'TimeoutError',
  'AwsCliMissing', 'AwsCliOutput', 'NoAccount', 'NoRegion', 'SignInFailed', 'StackUnreadable', 'UserIdMissing',
  'AccessDeniedException', 'ExpiredTokenException', 'InvalidParameterException', 'InvalidPasswordException',
  'LimitExceededException', 'NotAuthorizedException', 'ResourceNotFoundException', 'ThrottlingException',
  'TooManyRequestsException', 'UserNotFoundException', 'UsernameExistsException', 'ValidationError',
]);

// The kind of an error, for a line. The message of an error may quote what was
// sent, such as a password, so no line repeats it. A name outside the list
// could be any text too, so it becomes `UnlistedError`.
export function errorName(error) {
  return ERROR_NAMES.has(error?.name) ? error.name : 'UnlistedError';
}

// A commit hash for a line, or `unknown` for any text that is not one.
export function commitHash(text) {
  return typeof text === 'string' && /^[0-9a-f]{7,40}$/.test(text) ? text : 'unknown';
}

// Runs `work` and then `cleanup`, also when `work` threw. The caller sees the
// error of `work`. A cleanup that fails after it goes to `report` and is not
// thrown, because a throw from a `finally` block would replace the error that
// was on its way. A cleanup that fails after a `work` that passed is thrown.
export async function withCleanup(work, cleanup, report) {
  let result;
  try {
    result = await work();
  } catch (error) {
    try {
      await cleanup();
    } catch (cleanupError) {
      report(cleanupError);
    }
    throw error;
  }
  await cleanup();
  return result;
}

// A four-digit code that is not `code`: the next one, and 0000 after 9999. The
// smoke script sends it as the wrong handoff code.
export function wrongCode(code) {
  if (typeof code !== 'string' || !/^\d{4}$/.test(code)) throw new Error('wrongCode: a code has four digits');
  return String((Number(code) + 1) % 10000).padStart(4, '0');
}
