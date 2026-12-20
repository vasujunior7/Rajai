import { useState } from 'react';
import { Link } from 'react-router';

import { useSignOut, useViewer } from '../app/context';
import { setLang, useLang, WORDS } from '../lib/words';
import { ConfirmSheet } from './BottomSheet';
import { BackIcon } from './Icons';
import { Wordmark } from './Wordmark';

interface Props {
  /** The name of the screen. Leave it out on the feed, which shows the name of the app. */
  title?: string;
  /** Where the back arrow goes. A screen opened from another screen has one. */
  back?: string;
}

/** The bar at the top of every signed-in screen, with the account of the person at its end. */
export function TopBar({ title, back }: Props) {
  return (
    <header className={back ? 'rj-topbar rj-topbar--back' : 'rj-topbar'}>
      <div className="rj-topbar__identity">
        <Link to="/" className="rj-topbar__brand" aria-label="Rajai, the board">
          <Wordmark />
        </Link>
        {back && (
          <Link to={back} className="rj-iconbtn" aria-label="Back">
            <BackIcon />
          </Link>
        )}
        {title && <h1 className="rj-topbar__title">{title}</h1>}
      </div>
      <LangSwitch />
      <Account />
    </header>
  );
}

/** English or Hinglish for the main buttons. The choice stays on this phone. */
function LangSwitch() {
  const lang = useLang();
  const w = WORDS[lang];
  return (
    <button type="button" className="rj-lang" aria-label={w.switchLabel} onClick={() => setLang(lang === 'en' ? 'hi' : 'en')}>
      {w.switchTo}
    </button>
  );
}

function Account() {
  const viewer = useViewer();
  const signOut = useSignOut();
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);

  return (
    <>
      <button type="button" className="rj-iconbtn" aria-label={`Your account, ${viewer.name}`} onClick={() => setOpen(true)}>
        <span className="rj-account__badge" aria-hidden="true">
          {viewer.name.slice(0, 1).toUpperCase() || '?'}
        </span>
      </button>
      <ConfirmSheet
        open={open}
        onClose={() => setOpen(false)}
        title={`Signed in as ${viewer.name}`}
        body="Your jobs stay on the board while you are signed out."
        confirmLabel="Sign out"
        cancelLabel="Stay signed in"
        busy={leaving}
        onConfirm={() => {
          setLeaving(true);
          void signOut();
        }}
      />
    </>
  );
}
