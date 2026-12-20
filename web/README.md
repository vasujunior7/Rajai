# Rajai web app

The phone-first web app: sign in, land on the board, open the four routes. Tasks C2 to C6 of `docs/PLAN.md` build on it.

## The look: a Jaipuri razai

A rajai is a quilt, and the quilts of Jaipur are block-printed cotton held by a running stitch. The app is that quilt.

- **Idea.** The screen is the indigo field of the quilt. Everything a person reads sits on a cotton patch, and a dashed
  running stitch holds each patch. The stitch is the one structural line of the app: it edges a card, a sheet, the tab
  bar and the price tag, and it underlines a quiet button. No grey shadows, no gradients.
- **The one loud thing** is the turmeric tag. It carries a price and the main action of a screen, and nothing else.
- **Type.** Baloo 2 (weights 500 to 800) for names, prices, buttons and the code. Hind (400, 600) for everything a person
  reads. Both come from Indian foundries and ship in the bundle. Sizes: 13, 15, 17, 21, 28, 40 px, and 72 px for the code.
  Sentence case everywhere. No capitals for labels.
- **Colour.** Indigo `neel` (950 tab bar, 900 ink, 700 field), cotton `rui` (50 patch), turmeric `haldi` (400), madder
  red `majith` (600) for what went wrong, leaf green `patta` (600) for done. Every pair of text and surface is tested
  for WCAG AA in `test/contrast.test.ts`.
- **Space.** Phones use one column with 16 px gutters and bottom navigation. From 768 px, navigation moves to the top
  and the centred board fits two to four columns of jobs. A touch target is 44 px or more, a control is 48 px.
- **A card** is a patch: cotton, a 14 px corner, a stitch 6 px inside the edge, and a hard 3 px edge below it in the
  deepest indigo, which is the thickness of the cloth. Title left, price tag right and a little askew, then the way
  from pickup to drop as two dots joined by a dotted line.
- **A button** is 48 px high with a 10 px corner. The main one is turmeric with a darker hem below it, and it sinks 2 px
  when pressed. The second is an outline in the ink of its surface. The quiet one is text with a stitched underline. A
  button that cannot be pressed loses its dye. One that is working stays pressed down.
- **Corners** grow with the cloth: 6 px tag, 10 px control, 14 px patch, 22 px sheet.
- **Motion** answers a touch and nothing else: a press sinks (90 ms), a sheet rises (260 ms). Nothing moves when a page
  loads. All of it stops under `prefers-reduced-motion`.
- **Words** are short and plain, as a student would say them. A button says what it does, and a sheet repeats those words.

Every value is in `src/styles/tokens.css`. A component holds no colour, size or duration of its own.

## Run it

```
npm ci
npm run dev:mock   # the app on http://localhost:5173, signed in through the mock server (npm start in web/mock)
npm run dev        # the app against a real pool: put the four VITE_ values of section 5.8 in .env.local
npm test           # type-check, then the unit tests, one of which builds the app
npm run e2e        # Chromium on mocks at phone, tablet and desktop widths. Screenshots go to SHOTS_DIR or e2e/shots
npm run build      # what scripts/deploy-web.mjs runs
```

`dev:mock` shows a development sign-in with the four people of the mock server. Use two browser profiles to be two of
them. A production build has no such screen and no `/dev/kit`, and `test/build.test.ts` proves it.

## What is where

| You need | It is in |
|---|---|
| A route to fill in | `src/routes/Feed.tsx`, `Post.tsx`, `Job.tsx`, `Mine.tsx`. Each exports `Component` and loads on its own |
| The API | `useApi()` from `src/app/context.tsx`. One function per row of section 5.4, in `src/api/client.ts` |
| The answer of a call | `ApiResult<T>`: the data, or one `ApiError` of four kinds. Nothing throws. `errorSentence(error)` is the line to show |
| A read with loading, error and retry | `useLoad(read, deps, { pollMs })` from `src/api/useLoad.ts` |
| Who is signed in | `useViewer()`: `sub` is the `viewerId` of `nextActions`, `name` is for the screen |
| The layout of a screen | `<Screen title back>` from `src/components/Screen.tsx` |
| The shared pieces | `src/components/`, all shown at `/dev/kit` under `npm run dev:mock` |
| A log line | `log()` from `src/lib/log.ts`. Its type has no field for free text |
| Prices and time left | `rupees()`, `timeLeft()` and `KIND_LABEL` in `src/lib/format.ts` |

A form sits on a patch (`className="rj-patch"`), because a field and an error line are made for cotton.
