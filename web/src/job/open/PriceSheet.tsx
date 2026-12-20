import { Price, Proposal } from '@oddjobs/contracts';
import { useState, type FormEvent } from 'react';

import { BottomSheet } from '../../components/BottomSheet';
import { Button } from '../../components/Button';
import { AlertIcon } from '../../components/Icons';
import { TextField } from '../../components/TextField';

interface Props {
  onClose: () => void;
  title: string;
  /** One line under the title, when the sheet has something to warn about. */
  lead?: string;
  /** Under the price field: the price this one answers. */
  hint: string;
  /** The words of the send button for the price typed so far: "Offer ₹30". */
  sendLabel: (price: number | undefined) => string;
  busy: boolean;
  /** Why the last send did not go through, when the sheet stays open. */
  error?: string;
  onSend: (price: number, note: string) => void;
}

const NOTE_MAX = Proposal.shape.note.maxLength ?? undefined;
const PRICE_ERROR = `Type a price in whole rupees, from ${Price.minValue} to ${Price.maxValue}.`;

/** The price a person typed, if it is one the contract takes. */
function readPrice(typed: string): number | undefined {
  const text = typed.trim();
  if (!/^\d+$/.test(text)) return undefined;
  const parsed = Price.safeParse(Number(text));
  return parsed.success ? parsed.data : undefined;
}

/** A sheet that asks for a price and a short note. It opens when it is rendered, with empty fields. */
export function PriceSheet({ onClose, title, lead, hint, sendLabel, busy, error, onSend }: Props) {
  const [typed, setTyped] = useState('');
  const [note, setNote] = useState('');
  const [tried, setTried] = useState(false);
  const price = readPrice(typed);

  const send = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (price !== undefined) onSend(price, note.trim());
  };

  return (
    <BottomSheet open onClose={onClose} title={title}>
      <form className="rj-pricesheet" onSubmit={send} noValidate>
        {lead && <p className="rj-pricesheet__lead">{lead}</p>}
        <TextField
          label="Your price"
          hint={hint}
          prefix="₹"
          inputMode="numeric"
          autoComplete="off"
          enterKeyHint="send"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          error={tried && price === undefined ? PRICE_ERROR : undefined}
        />
        <TextField
          label="Add a note"
          hint="If you like. One line about why."
          multiline
          rows={2}
          maxLength={NOTE_MAX}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
        {error && (
          <p className="rj-field__error" role="alert">
            <AlertIcon size={18} />
            {error}
          </p>
        )}
        <div className="rj-sheet__actions">
          <Button type="submit" block busy={busy}>
            {sendLabel(price)}
          </Button>
          <Button kind="quiet" block onClick={onClose}>
            Not now
          </Button>
        </div>
      </form>
    </BottomSheet>
  );
}
