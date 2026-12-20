import { CreateJobInput, deadlineProblem, type JobKind, type Point } from '@oddjobs/contracts';

/** What the person has typed and picked. `fill` of `usePostForm` sets any number of these at once. */
export interface PostValues {
  kind: JobKind;
  title: string;
  details: string;
  pickup: string;
  dropArea: string;
  dropExact: string;
  /** As typed. It is whole rupees once it is checked. */
  price: string;
  /** Minutes from now until the job closes. */
  dueInMinutes: number;
  /** The box "Show this job to people near me". */
  nearMe: boolean;
}

export const BLANK: PostValues = { kind: 'FETCH', title: '', details: '', pickup: '', dropArea: '', dropExact: '', price: '', dueInMinutes: 60, nearMe: false };

/** A field of the request, which is also where an error of the API points. */
export type Field = keyof CreateJobInput;
export type FieldErrors = Partial<Record<Field, string>>;

/** The fields of the request that each value feeds. */
export const FIELDS_OF: Readonly<Record<keyof PostValues, readonly Field[]>> = {
  kind: ['kind'],
  title: ['title'],
  details: ['details'],
  pickup: ['pickup'],
  dropArea: ['dropArea'],
  dropExact: ['dropExact'],
  price: ['listedPrice'],
  dueInMinutes: ['deadline'],
  nearMe: ['lat', 'lon'],
};

const NO_PLACE = 'Your place did not go through. Untick this box, or share your place again on the board.';

/** What to fix, one sentence for each field. */
const SENTENCE: Readonly<Record<Field, string>> = {
  kind: 'Pick what kind of job this is.',
  title: 'Say what you need in 3 to 80 letters.',
  details: 'Keep this to 280 letters.',
  pickup: 'Say where to get it in 2 to 60 letters.',
  dropArea: 'Name your hostel or block in 2 to 40 letters.',
  dropExact: 'Keep this to 60 letters.',
  listedPrice: 'Type a whole number of rupees from 0 to 500.',
  deadline: 'Pick a time from 10 minutes to 24 hours from now.',
  lat: NO_PLACE,
  lon: NO_PLACE,
};

export const isField = (key: PropertyKey | undefined): key is Field => typeof key === 'string' && key in SENTENCE;

const MINUTE = 60_000;

export type Checked = { ok: true; input: CreateJobInput } | { ok: false; errors: FieldErrors };

/**
 * Turns the values into the request, by the schema of the contract. The
 * deadline counts from `now`. The place goes in only when the box is ticked.
 */
export function checkPost(values: PostValues, now: Date, place: Point | undefined): Checked {
  const exact = values.dropExact.trim();
  const candidate = {
    kind: values.kind,
    title: values.title,
    details: values.details,
    pickup: values.pickup,
    dropArea: values.dropArea,
    ...(exact === '' ? {} : { dropExact: exact }),
    listedPrice: /^\d+$/.test(values.price.trim()) ? Number(values.price) : Number.NaN,
    deadline: new Date(now.getTime() + values.dueInMinutes * MINUTE).toISOString(),
    ...(values.nearMe && place !== undefined ? place : {}),
  };

  const errors: FieldErrors = {};
  const parsed = CreateJobInput.safeParse(candidate);
  for (const issue of parsed.error?.issues ?? []) {
    const field = issue.path[0];
    if (isField(field)) errors[field] = SENTENCE[field];
  }
  if (deadlineProblem(candidate.deadline, now) !== undefined) errors.deadline = SENTENCE.deadline;

  return parsed.success && errors.deadline === undefined ? { ok: true, input: parsed.data } : { ok: false, errors };
}
