import { rupees } from '../lib/format';

/** A price in whole rupees, on the turmeric tag. */
export function Price({ amount, size = 'tag' }: { amount: number; size?: 'tag' | 'large' }) {
  const text = rupees(amount);
  return (
    <span className={size === 'large' ? 'rj-price rj-price--large' : 'rj-price'}>
      {text.startsWith('₹') ? (
        <>
          <span className="rj-price__sign">₹</span>
          {amount}
        </>
      ) : (
        text
      )}
    </span>
  );
}
