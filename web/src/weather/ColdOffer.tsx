import { Price, type Point } from '@oddjobs/contracts';
import { useState, useSyncExternalStore } from 'react';

import { useApi } from '../app/context';
import { Button } from '../components/Button';
import { rupees } from '../lib/format';
import { log } from '../lib/log';
import { weatherSource } from './readings';
import './weather.css';

interface Props {
  place: Point | undefined;
  price: string;
  onPrice: (price: string) => void;
}

const LIMIT = Price.maxValue ?? Infinity;

export function ColdOffer({ place, price, onPrice }: Props) {
  const source = weatherSource(useApi(), place);
  const reading = useSyncExternalStore(source.subscribe, source.reading);
  const [tip, setTip] = useState<{ amount: number; price: string }>();

  if (tip !== undefined) {
    return price === tip.price ? (
      <p className="rj-cold-offer rj-cold-offer--added" role="status">{rupees(tip.amount)} added for the runner.</p>
    ) : null;
  }
  if (reading === undefined || reading.coldTip <= 0) return null;

  const typed = price.trim();
  const checked = Price.safeParse(/^\d*$/.test(typed) ? Number(typed) : Number.NaN);
  const amount = checked.success ? Math.min(reading.coldTip, LIMIT - checked.data) : reading.coldTip;
  if (amount <= 0) return null;

  return (
    <div className="rj-cold-offer">
      <p>{Math.round(reading.tempC)} °C outside. Tip your runner?</p>
      <Button kind="quiet" disabled={!checked.success} onClick={() => {
        if (!checked.success) return;
        const next = String(checked.data + amount);
        setTip({ amount, price: next });
        onPrice(next);
        log({ event: 'weather.tip', outcome: 'added' });
      }}>
        Add {rupees(amount)}
      </Button>
    </div>
  );
}
