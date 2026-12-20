import { useEffect, useState } from 'react';

import { Banner } from '../components/Banner';
import { Loading } from '../components/Loading';
import { Wordmark } from '../components/Wordmark';
import type { MockPort, Person } from './mock';

/** The development sign-in: pick one of the people of the mock server. */
export function DevSignIn({ port }: { port: MockPort }) {
  const [people, setPeople] = useState<Person[]>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setPeople(undefined);
    void port.people().then((found) => {
      if (live) setPeople(found);
    });
    return () => {
      live = false;
    };
  }, [port, attempt]);

  return (
    <div className="rj-app">
      <main className="rj-signin">
        <header className="rj-signin__head">
          <Wordmark size="large" />
          <p className="rj-devtag">Development tool. Not part of the app.</p>
        </header>
        <section className="rj-patch rj-signin__patch" aria-labelledby="dev-signin-title">
          <h1 id="dev-signin-title" className="rj-signin__title">
            Sign in as
          </h1>
          <p className="rj-signin__lead">These four people live in the mock server. Open a second browser profile to be two of them at once.</p>
          {people === undefined && <Loading label="Finding the mock server" rows={2} />}
          {people?.length === 0 && (
            <Banner onRetry={() => setAttempt((n) => n + 1)}>The mock server is not answering. Start it with npm start in web/mock.</Banner>
          )}
          <ul className="rj-people">
            {people?.map((person) => (
              <li key={person.sub}>
                <button type="button" className="rj-person" onClick={() => void port.signInAs(person.sub)}>
                  <span className="rj-person__initial" aria-hidden="true">
                    {person.name.slice(0, 1)}
                  </span>
                  <span className="rj-person__name">{person.name}</span>
                  <span className="rj-person__board">{person.board === 'open' ? 'Open board' : person.board}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}
