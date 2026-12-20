// The four people of the mock. Each token is ready to send as `Authorization: Bearer <token>`.
import { encodeToken, readCaller, type Claims } from './auth';

export type Persona = { sub: string; name: string; email: string; board: string; token: string };

function persona(sub: string, name: string, email: string, verified: boolean): Persona {
  const claims: Claims = { sub, email, email_verified: verified, name, token_use: 'id' };
  const token = encodeToken(claims);
  const read = readCaller(`Bearer ${token}`);
  if (read.kind !== 'caller') throw new Error(`persona ${sub}: token does not read back`);
  return { sub, name, email, board: read.caller.board, token };
}

export const ASHA = persona('11111111-1111-4111-8111-111111111111', 'Asha', 'asha@campus.example', true);
export const RAVI = persona('22222222-2222-4222-8222-222222222222', 'Ravi', 'ravi@campus.example', true);
export const MEERA = persona('33333333-3333-4333-8333-333333333333', 'Meera', 'meera@campus.example', true);
// An address outside the list gets no code on an open stage, so it stays unverified (section 5.1).
export const SAM = persona('44444444-4444-4444-8444-444444444444', 'Sam', 'sam@mail.example', false);

export const PERSONAS: readonly Persona[] = [ASHA, RAVI, MEERA, SAM];
