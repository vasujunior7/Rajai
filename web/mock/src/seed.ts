// The state a person meets first. Every job and offer here is made by calling the API itself at a
// time in the past, so the seed can hold nothing that the rules would refuse.
import { JobResponse, OfferResponse, type Job, type JobKind } from '@oddjobs/contracts';
import { DEFAULT_PLACE } from './assist';
import { encodeToken } from './auth';
import { handle } from './handle';
import { ASHA, MEERA, RAVI, SAM } from './personas';
import { emptyState, type State } from './state';

type Poster = { token: string };

/** A poster who only fills the board. Nobody signs in as one of them. */
function extra(n: number, name: string, domain: string): Poster {
  return {
    token: encodeToken({
      sub: `00000000-0000-4000-8000-00000000000${n}`,
      email: `${name.toLowerCase()}@${domain}`,
      email_verified: domain === 'campus.example',
      name,
      token_use: 'id',
    }),
  };
}

const KABIR = extra(1, 'Kabir', 'campus.example');
const NISHA = extra(2, 'Nisha', 'campus.example');
const TANVI = extra(3, 'Tanvi', 'campus.example');
const IMRAN = extra(4, 'Imran', 'mail.example');
const LEELA = extra(5, 'Leela', 'mail.example');
const JOY = extra(6, 'Joy', 'post.example');

type SeedJob = {
  by: Poster;
  /** Minutes before now that the job was posted. */
  ago: number;
  /** Minutes after now that the job is due. */
  due: number;
  kind: JobKind;
  title: string;
  details: string;
  pickup: string;
  dropArea: string;
  dropExact?: string;
  listedPrice: number;
  /** Hundredths of a degree north and east of the default place. One step is about 1 km. */
  at?: readonly [north: number, east: number];
};

const BOARD: readonly SeedJob[] = [
  // campus.example
  { by: KABIR, ago: 4, due: 25, kind: 'FETCH', title: 'Half a litre of milk from the night canteen', details: 'Toned, one packet. The canteen shuts at half past eleven.', pickup: 'Night canteen', dropArea: 'BH-3', dropExact: 'Room 214, second floor', listedPrice: 20, at: [0, 0] },
  { by: NISHA, ago: 9, due: 40, kind: 'FETCH', title: 'Two samosas and a chai before the mess closes', details: 'Chai in a paper cup with a lid, please.', pickup: 'Mess 2 counter', dropArea: 'GH-1', dropExact: 'Room 31', listedPrice: 15, at: [1, 0] },
  { by: TANVI, ago: 15, due: 120, kind: 'BORROW', title: 'Laptop charger for the night, 65 W round pin', details: 'Mine died an hour before a submission. Back by 8 am.', pickup: 'Any hostel', dropArea: 'Library', dropExact: 'Reading hall, table by the heater', listedPrice: 30, at: [0, 1] },
  { by: MEERA, ago: 22, due: 90, kind: 'FETCH', title: 'Twelve pages printed at the print shop', details: 'Black and white, both sides. I will send the file.', pickup: 'Print shop, academic block', dropArea: 'GH-2', dropExact: 'Room 12', listedPrice: 25, at: [1, 1] },
  { by: KABIR, ago: 35, due: 180, kind: 'OTHER', title: 'Carry a carton from the main gate to my room', details: 'About 8 kg. The courier will not come in after dark.', pickup: 'Main gate', dropArea: 'BH-1', dropExact: 'Room 5, ground floor', listedPrice: 40, at: [2, 0] },
  { by: NISHA, ago: 60, due: 55, kind: 'FETCH', title: 'My blanket from the laundry room before it locks', details: 'Blue check, token 47, on the top shelf.', pickup: 'Laundry room, BH-2', dropArea: 'BH-4', dropExact: 'Room 320', listedPrice: 20, at: [2, 2] },
  { by: TANVI, ago: 75, due: 480, kind: 'OTHER', title: 'Help push-start a scooter that will not start in the cold', details: 'Two people for five minutes should do it.', pickup: 'Parking at gate 2', dropArea: 'Gate 2', listedPrice: 50, at: [3, 1] },
  { by: RAVI, ago: 90, due: 150, kind: 'FETCH', title: 'Instant noodles and six eggs from the back-gate shop', details: 'Any brand of noodles, two packets.', pickup: 'Shop outside the back gate', dropArea: 'BH-3', dropExact: 'Room 118', listedPrice: 35, at: [4, 0] },
  { by: MEERA, ago: 110, due: 1200, kind: 'BORROW', title: 'Game controller for the hostel tournament tomorrow', details: 'Wired or wireless, with its cable.', pickup: 'Any hostel', dropArea: 'GH-2', dropExact: 'Common room', listedPrice: 45 },
  // open
  { by: IMRAN, ago: 6, due: 35, kind: 'FETCH', title: 'A flask of tea from the stall at the corner', details: 'Less sugar. I have the flask, come and take it first.', pickup: 'Tea stall at the corner', dropArea: 'Block C', dropExact: 'Flat 2, first floor', listedPrice: 20, at: [0, 0] },
  { by: LEELA, ago: 18, due: 130, kind: 'BORROW', title: 'Phone charger with a type C plug for two hours', details: 'Left mine on the bus.', pickup: 'Anywhere near the gate', dropArea: 'Guest house', dropExact: 'Room 4', listedPrice: 15, at: [1, 0] },
  { by: JOY, ago: 33, due: 75, kind: 'OTHER', title: 'Help carry a heater up two floors', details: 'It is heavy, not fragile. Ten minutes.', pickup: 'Block A entrance', dropArea: 'Block A', dropExact: 'Flat 9', listedPrice: 40 },
  { by: SAM, ago: 50, due: 200, kind: 'FETCH', title: 'Bread and butter from the corner shop', details: 'One brown loaf and a small pack of butter.', pickup: 'Corner shop', dropArea: 'Block B', dropExact: 'Flat 6', listedPrice: 30, at: [2, 1] },
  { by: LEELA, ago: 80, due: 420, kind: 'FETCH', title: 'Woollen socks from the market stall', details: 'Two pairs, any dark colour, size 8.', pickup: 'Market stall by the bus stop', dropArea: 'Guest house', dropExact: 'Room 4', listedPrice: 50, at: [3, 0] },
];

const HEATER: SeedJob = { by: ASHA, ago: 48, due: 300, kind: 'BORROW', title: 'Room heater for one night', details: 'Exam tomorrow and my window does not shut.', pickup: 'Any hostel', dropArea: 'GH-1', dropExact: 'Room 108', listedPrice: 60 };

export function seedState(now: Date): State {
  const state = emptyState();
  const shifted = (minutes: number) => new Date(now.getTime() + minutes * 60_000);

  const play = (who: Poster, minutesAgo: number, path: string, body?: unknown): unknown => {
    const answer = handle(
      {
        method: 'POST',
        path,
        query: {},
        authorization: `Bearer ${who.token}`,
        body: body === undefined ? undefined : JSON.stringify(body),
        requestId: 'seed',
      },
      state,
      shifted(-minutesAgo),
    );
    if (answer.status >= 300) throw new Error(`seed: POST ${path} answered ${answer.status}`);
    return answer.body;
  };
  const post = ({ by, ago, due, at, ...text }: SeedJob): Job => {
    const place = at === undefined ? {} : { lat: DEFAULT_PLACE.lat + at[0] / 100, lon: DEFAULT_PLACE.lon + at[1] / 100 };
    return JobResponse.parse(play(by, ago, '/v1/jobs', { ...text, ...place, deadline: shifted(due).toISOString() })).job;
  };

  // Oldest first, so the ids count up with the age of the jobs.
  for (const row of [...BOARD].sort((a, b) => b.ago - a.ago)) post(row);

  // Under way: Ravi is fetching Asha's tea.
  const tea = post({ by: ASHA, ago: 30, due: 45, kind: 'FETCH', title: 'Ginger tea and a bun from the night canteen', details: 'Bun toasted if they still do it.', pickup: 'Night canteen', dropArea: 'GH-1', dropExact: 'Room 108', listedPrice: 25, at: [0, 0] });
  play(RAVI, 12, `/v1/jobs/${tea.jobId}/claim`);

  // A haggle in its second round, with the turn at Ravi.
  const calculator = post({ by: ASHA, ago: 40, due: 600, kind: 'BORROW', title: 'Scientific calculator for the 9 am paper', details: 'Any model the exam hall allows.', pickup: 'Any hostel', dropArea: 'GH-1', dropExact: 'Room 108', listedPrice: 30 });
  const first = OfferResponse.parse(play(RAVI, 8, `/v1/jobs/${calculator.jobId}/offers`, { price: 45, note: 'It is a long walk across in this cold.' })).offer;
  play(ASHA, 5, `/v1/jobs/${calculator.jobId}/offers/${RAVI.sub}/counter`, { price: 35, note: 'I can do 35, and it is back with you by noon.', version: first.version });

  // A first offer that waits for Asha.
  const heater = post(HEATER);
  play(MEERA, 20, `/v1/jobs/${heater.jobId}/offers`, { price: 80, note: 'Mine is a 1000 W one, and I need it back by 7.' });

  // Finished: Meera brought Ravi his muffler.
  const muffler = post({ by: RAVI, ago: 170, due: -60, kind: 'FETCH', title: 'My muffler from lecture hall 3', details: 'Grey, on the last bench by the window.', pickup: 'Lecture hall 3', dropArea: 'BH-3', dropExact: 'Room 118', listedPrice: 20, at: [1, 0] });
  play(MEERA, 160, `/v1/jobs/${muffler.jobId}/claim`);
  play(MEERA, 140, `/v1/jobs/${muffler.jobId}/handoff`, { code: state.jobs.get(muffler.jobId)?.handoffCode });

  // Past its deadline with no taker: still OPEN in the store, and in no feed.
  post({ by: ASHA, ago: 200, due: -20, kind: 'FETCH', title: 'Hot water for a flask from the mess', details: 'Before the geyser is switched off.', pickup: 'Mess 1', dropArea: 'GH-1', dropExact: 'Room 108', listedPrice: 10 });

  return state;
}
