import type { SVGProps } from 'react';

// The icons ship as code. Each one is decoration: the control that holds it has the name.
function Icon({ children, size = 24, ...rest }: SVGProps<SVGSVGElement> & { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  );
}

type Props = { size?: number };

export const BoardIcon = (props: Props) => (
  <Icon {...props}>
    <rect x="3.5" y="4" width="17" height="6.5" rx="2" />
    <rect x="3.5" y="13.5" width="17" height="6.5" rx="2" />
  </Icon>
);

export const PlusIcon = (props: Props) => (
  <Icon {...props} strokeWidth="2.6">
    <path d="M12 5.5v13M5.5 12h13" />
  </Icon>
);

export const MineIcon = (props: Props) => (
  <Icon {...props}>
    <circle cx="12" cy="8.5" r="3.8" />
    <path d="M4.5 20c1-3.6 4-5.4 7.5-5.4s6.5 1.8 7.5 5.4" />
  </Icon>
);

export const BackIcon = (props: Props) => (
  <Icon {...props} strokeWidth="2.4">
    <path d="M14.5 5.5 8 12l6.5 6.5" />
  </Icon>
);

export const AlertIcon = (props: Props) => (
  <Icon {...props}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.8v5M12 16.2v.1" />
  </Icon>
);

/** The four-petal buti of the block print. The one drawn mark of the app. */
export function Buti({ size = 24 }: Props) {
  const petal = 'M0 0C-4-3.7-4-8 0-12 4-8 4-3.7 0 0Z';
  return (
    <svg width={size} height={size} viewBox="-13 -13 26 26" fill="currentColor" aria-hidden="true" focusable="false">
      {[0, 90, 180, 270].map((turn) => (
        <path key={turn} d={petal} transform={`rotate(${turn})`} />
      ))}
    </svg>
  );
}

export const CheckIcon = (props: Props) => (
  <Icon {...props} strokeWidth="2.8">
    <path d="m5.5 12.5 4.2 4.2 8.8-9.4" />
  </Icon>
);
