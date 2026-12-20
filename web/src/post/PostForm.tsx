import type { JobKind } from '@oddjobs/contracts';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';

import { errorSentence, type ApiError } from '../api/client';
import { useApi, useViewer } from '../app/context';
import { Banner } from '../components/Banner';
import { Button } from '../components/Button';
import { AlertIcon, CheckIcon } from '../components/Icons';
import { TextField } from '../components/TextField';
import { useNow } from '../feed/useNow';
import { KIND_LABEL } from '../lib/format';
import { log } from '../lib/log';
import { usePlace } from '../place/usePlace';
import { ColdOffer } from '../weather/ColdOffer';
import { checkPost, isField, type Field, type FieldErrors, type PostValues } from './check';
import { Choices } from './Choices';
import './post.css';
import type { PostFormState } from './usePostForm';

const KINDS = (['FETCH', 'BORROW', 'OTHER'] as const).map((value) => ({ value, label: KIND_LABEL[value] }));

export const DUE = [
  { value: 30, label: '30 min' },
  { value: 60, label: '1 hour' },
  { value: 120, label: '2 hours' },
  { value: 240, label: '4 hours' },
];

/** An example of each kind, in the words of the seeded board. */
const EXAMPLE: Readonly<Record<JobKind, { title: string; pickup: string }>> = {
  FETCH: { title: 'Milk from the night canteen', pickup: 'Night canteen' },
  BORROW: { title: 'A laptop charger for tonight', pickup: 'Any hostel' },
  OTHER: { title: 'Help carrying a carton', pickup: 'Main gate' },
};

const clock = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit' });

/** What the API said about fields, as errors beside them. Undefined when it named no field of this form. */
function fieldErrors(error: ApiError): FieldErrors | undefined {
  if (error.kind !== 'api') return undefined;
  if (error.code === 'ITEM_BLOCKED') return { title: error.message };
  const named = Object.entries(error.fields ?? {}).filter((entry): entry is [Field, string] => isField(entry[0]));
  return named.length === 0 ? undefined : Object.fromEntries(named);
}

/** The form that posts a job. It sends nothing while a field is wrong, and opens the new job once it is posted. */
export function PostForm({ form, marked }: { form: PostFormState; marked: Partial<PostValues> }) {
  const { values, fill, refused, refuse } = form;
  const api = useApi();
  const navigate = useNavigate();
  const { place } = usePlace(useViewer().sub);
  const now = useNow(30_000);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [wrongAt, setWrongAt] = useState(0);
  const formElement = useRef<HTMLFormElement>(null);
  const nearId = useId();

  const checked = checkPost(values, now, place);
  const errors: FieldErrors = { ...(tried && !checked.ok ? checked.errors : {}), ...refused };

  // After a press that posted nothing, the first wrong field takes the focus, and a screen reader says its sentence.
  useEffect(() => {
    if (wrongAt > 0) formElement.current?.querySelector<HTMLElement>('[aria-invalid="true"]:not(fieldset), [aria-invalid="true"] input')?.focus();
  }, [wrongAt]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setFailure(undefined);
    const ready = checkPost(values, new Date(), place);
    if (!ready.ok) {
      setTried(true);
      setWrongAt((count) => count + 1);
      log({ event: 'post.submit', outcome: 'invalid', fields: Object.keys(ready.errors).filter(isField) });
      return;
    }

    setBusy(true);
    const answer = await api.createJob(ready.input);
    setBusy(false);
    if (answer.ok) {
      log({ event: 'post.submit', outcome: 'posted', withPlace: ready.input.lat !== undefined });
      void navigate(`/jobs/${encodeURIComponent(answer.data.job.jobId)}`);
      return;
    }

    const { error } = answer;
    log({ event: 'post.submit', outcome: error.kind === 'api' ? 'refused' : 'failed', ...(error.kind === 'api' ? { code: error.code } : {}) });
    const beside = fieldErrors(error);
    if (beside === undefined) {
      setFailure(errorSentence(error));
      return;
    }
    refuse(beside);
    setWrongAt((count) => count + 1);
  }

  const wasFilled = (field: keyof PostValues) => (marked[field] === values[field] ? true : undefined);
  const placeError = errors.lat ?? errors.lon;
  const example = EXAMPLE[values.kind];
  const closes = clock.format(new Date(now.getTime() + values.dueInMinutes * 60_000));

  return (
    <form className="rj-post" ref={formElement} onSubmit={submit} noValidate>
      <div className="rj-patch rj-post__patch" data-sentence-kind={wasFilled('kind')}>
        <Choices legend="What kind of job?" options={KINDS} value={values.kind} onChange={(kind) => fill({ kind })} error={errors.kind} />
        <TextField
          label="What do you need?"
          placeholder={example.title}
          value={values.title}
          data-sentence-filled={wasFilled('title')}
          onChange={(event) => fill({ title: event.target.value })}
          error={errors.title}
          autoComplete="off"
          enterKeyHint="next"
        />
        <TextField
          label="Anything else?"
          hint="Brand, size, when you are in. You can skip this."
          multiline
          value={values.details}
          onChange={(event) => fill({ details: event.target.value })}
          error={errors.details}
        />
      </div>

      <div className="rj-patch rj-post__patch">
        <TextField
          label="Where from?"
          placeholder={example.pickup}
          value={values.pickup}
          data-sentence-filled={wasFilled('pickup')}
          onChange={(event) => fill({ pickup: event.target.value })}
          error={errors.pickup}
          autoComplete="off"
          enterKeyHint="next"
        />
        <TextField
          label="Where to?"
          hint="Your hostel or block. Everyone on the board sees this."
          placeholder="BH-3"
          value={values.dropArea}
          data-sentence-filled={wasFilled('dropArea')}
          onChange={(event) => fill({ dropArea: event.target.value })}
          error={errors.dropArea}
          autoComplete="off"
          enterKeyHint="next"
        />
        <TextField
          label="Your exact door"
          hint="Only the person who takes the job sees this."
          placeholder="Room 214, second floor"
          value={values.dropExact}
          onChange={(event) => fill({ dropExact: event.target.value })}
          error={errors.dropExact}
          autoComplete="off"
          enterKeyHint="next"
        />
      </div>

      <div className="rj-patch rj-post__patch" data-sentence-deadline={wasFilled('dueInMinutes')}>
        <TextField
          label="What will you pay?"
          hint="Whole rupees, up to 500. Type 0 to ask a favour."
          prefix="₹"
          inputMode="numeric"
          placeholder="40"
          value={values.price}
          data-sentence-filled={wasFilled('price')}
          onChange={(event) => fill({ price: event.target.value })}
          error={errors.listedPrice}
          autoComplete="off"
          enterKeyHint="done"
        />
        <ColdOffer place={place} price={values.price} onPrice={(price) => fill({ price })} />
        <Choices
          legend="By when?"
          hint={`The job closes at ${closes}.`}
          options={DUE}
          value={values.dueInMinutes}
          onChange={(dueInMinutes) => fill({ dueInMinutes })}
          error={errors.deadline}
        />
        {place !== undefined && (
          <div className="rj-field">
            <label className="rj-check">
              <input
                type="checkbox"
                className="rj-check__input"
                checked={values.nearMe}
                onChange={(event) => fill({ nearMe: event.target.checked })}
                aria-invalid={placeError === undefined ? undefined : true}
                aria-describedby={placeError === undefined ? `${nearId}-hint` : `${nearId}-hint ${nearId}-error`}
              />
              <span className="rj-check__box" aria-hidden="true">
                <CheckIcon size={18} />
              </span>
              <span className="rj-check__label">Show this job to people near me</span>
            </label>
            <span className="rj-field__hint" id={`${nearId}-hint`}>
              Your rough spot goes with the job, so people nearby see how far it is.
            </span>
            {placeError !== undefined && (
              <p className="rj-field__error" id={`${nearId}-error`}>
                <AlertIcon size={18} />
                {placeError}
              </p>
            )}
          </div>
        )}
      </div>

      {failure !== undefined && <Banner>{failure}</Banner>}
      <Button type="submit" block busy={busy}>
        {busy ? 'Posting' : 'Post this job'}
      </Button>
    </form>
  );
}
