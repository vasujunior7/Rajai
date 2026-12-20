# Mock API

A local server that answers every route of section 5.4 of `docs/PLAN.md` from memory. The web app is built
and tested against it. It keeps nothing on disk and calls no network.

## Start

```sh
npm ci
npm start                 # http://127.0.0.1:8787
MOCK_PORT=9001 npm start  # another port
npm test                  # type check, then the suite
```

The seed has eleven open jobs on `campus.example` and five on `open`, a job that Ravi runs for Asha, a haggle
in its second round with the turn at Ravi, a finished job and an expired one. Reset after hours of running.

## The four people

`GET /__mock/personas` needs no token and answers `{ personas: [{ sub, name, email, board, token }] }`.
Send a token as `Authorization: Bearer <token>`. The mock reads its payload and checks no signature.

| Name | Address | Board |
|---|---|---|
| Asha, Ravi, Meera | verified, at `campus.example` | `campus.example` |
| Sam | not verified, at `mail.example` | `open` |

A call with no token gets 401 `{"message":"Unauthorized"}`, as API Gateway answers. A token whose
`token_use` is not `id` gets 401 `UNAUTHENTICATED` in the error shape of section 5.5.

## The /__mock routes

- `GET /__mock/personas`: the four people and their tokens.
- `POST /__mock/reset`: puts the state back to the seed, laid out around the clock of the mock.
- `POST /__mock/clock` with `{ "now": "2026-12-20T17:30:00.000Z" }`: sets the clock, and it stands still
  there. With `{}` the clock is the real time again. Set it and then reset for the same state every time.

The seed lies around the place `28.61, 77.21`, and one seeded job is more than 4 km from it. Any page on
`localhost` or `127.0.0.1` may call the mock. `GET /v1/assist/weather?lat=0&lon=0` answers 503.
