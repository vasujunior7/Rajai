import { NavLink } from 'react-router';

import { useWords } from '../lib/words';
import { BoardIcon, MineIcon, PlusIcon } from './Icons';

/** The three places of the app. A job page opens from a card and keeps the bar. */
export function TabBar() {
  const w = useWords();
  return (
    <nav className="rj-tabbar" aria-label="Main">
      <NavLink to="/" end className="rj-tab">
        <BoardIcon />
        {w.tabBoard}
      </NavLink>
      <NavLink to="/post" className="rj-tab rj-tab--post">
        <span className="rj-tab__post">
          <PlusIcon size={20} />
        </span>
        {w.tabPost}
      </NavLink>
      <NavLink to="/mine" className="rj-tab">
        <MineIcon />
        {w.tabMine}
      </NavLink>
    </nav>
  );
}
