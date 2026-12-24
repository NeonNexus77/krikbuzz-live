import { useRef } from 'react';
import { TABS } from '../useHashRoute.js';

const NAMES = { live: 'Live', predict: 'Predict', chat: 'Chat', ask: 'Ask', leaderboard: 'Leaderboard' };

// The ARIA tabs pattern: Tab reaches the chosen tab only, and the arrow keys,
// Home and End move between tabs.
export default function Tabs({ current }) {
  const list = useRef(null);
  // Replaced, not added: Back should leave the match, not walk through tabs.
  const open = (tab) => location.replace(`#/match/demo/${tab}`);

  function onKeyDown(event) {
    const at = TABS.indexOf(current);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: TABS.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    const index = (to + TABS.length) % TABS.length;
    open(TABS[index]);
    list.current.children[index].focus();
  }

  return (
    <div className="tabs" role="tablist" aria-label="Match sections" ref={list} onKeyDown={onKeyDown}>
      {TABS.map((tab) => (
        <button
          key={tab}
          type="button"
          role="tab"
          id={`tab-${tab}`}
          aria-selected={tab === current}
          aria-controls="tab-panel"
          tabIndex={tab === current ? 0 : -1}
          onClick={() => open(tab)}
        >
          {NAMES[tab]}
        </button>
      ))}
    </div>
  );
}
