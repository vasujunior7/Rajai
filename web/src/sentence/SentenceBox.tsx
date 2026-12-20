import type { JobDraft } from '@oddjobs/contracts';
import { useState, type FormEvent } from 'react';

import { useApi } from '../app/context';
import { Button } from '../components/Button';
import { TextField } from '../components/TextField';
import { log } from '../lib/log';
import type { PostValues } from '../post/check';
import './sentence.css';

interface Props {
  deadlines: readonly { value: number }[];
  onFill: (patch: Partial<PostValues>) => void;
}

interface Feedback {
  message: string;
  blocked?: boolean;
  chooseDeadline?: boolean;
}

const MINUTE = 60_000;

function blockedSentence(category: string) {
  switch (category) {
    case 'DRUGS': return 'Rajai does not post jobs for drugs.';
    case 'WEAPONS': return 'Rajai does not post jobs for weapons.';
    case 'PROXY': return "Rajai does not post jobs for marking someone's attendance.";
    default: return "This sentence describes a job Rajai can't post.";
  }
}

function formPatch(draft: JobDraft, deadlines: Props['deadlines']) {
  const { kind, title, pickup, dropArea, listedPrice, deadline } = draft;
  const minutesLeft = deadline === undefined ? undefined : Math.ceil((Date.parse(deadline) - Date.now()) / MINUTE);
  const dueInMinutes = deadlines.find(({ value }) => value === minutesLeft)?.value;

  const patch: Partial<PostValues> = {
    ...(kind === undefined ? {} : { kind }),
    ...(title === undefined ? {} : { title }),
    ...(pickup === undefined ? {} : { pickup }),
    ...(dropArea === undefined ? {} : { dropArea }),
    ...(listedPrice === undefined ? {} : { price: String(listedPrice) }),
    ...(dueInMinutes === undefined ? {} : { dueInMinutes }),
  };
  return { patch, chooseDeadline: deadline !== undefined && dueInMinutes === undefined };
}

export function SentenceBox({ deadlines, onFill }: Props) {
  const api = useApi();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>();

  async function parse(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const sentence = text.trim();
    if (busy || sentence === '') return;

    setBusy(true);
    setFeedback(undefined);
    const answer = await api.parseText({ text: sentence });
    setBusy(false);

    if (!answer.ok) {
      const { error } = answer;
      log({
        event: 'sentence.parse',
        outcome: 'failed',
        ...(error.kind === 'api' ? { code: error.code, requestId: error.requestId } : {}),
      });
      setFeedback({ message: "Couldn't read that sentence. You can still fill the form by hand." });
      return;
    }

    const { draft, blocked } = answer.data;
    const { patch, chooseDeadline } = formPatch(draft, deadlines);
    const count = Object.keys(patch).length;
    onFill(patch);
    log({ event: 'sentence.parse', outcome: blocked === undefined ? 'filled' : 'blocked', fields: count, chooseDeadline });
    const message = count === 0 ? 'Add the job details in the form below.' : 'Check the filled fields before posting.';
    setFeedback({
      message: blocked === undefined ? message : blockedSentence(blocked.category),
      blocked: blocked !== undefined,
      chooseDeadline,
    });
  }

  return (
    <form className="rj-patch rj-sentence" onSubmit={parse}>
      <TextField
        label="Describe your job in one sentence"
        placeholder="Milk from the parlour to BH-3 for 20"
        value={text}
        onChange={(event) => { setText(event.target.value); setFeedback(undefined); }}
        readOnly={busy}
        maxLength={280}
        autoComplete="off"
        enterKeyHint="go"
      />
      <Button kind="secondary" type="submit" busy={busy} disabled={text.trim() === ''}>
        {busy ? 'Reading sentence' : 'Fill the form'}
      </Button>
      {feedback !== undefined && (
        <div className="rj-sentence__feedback" role="status">
          <p className={feedback.blocked ? 'rj-sentence__blocked' : undefined}>{feedback.message}</p>
          {feedback.chooseDeadline && <p>Choose a deadline under “By when?”</p>}
        </div>
      )}
    </form>
  );
}
