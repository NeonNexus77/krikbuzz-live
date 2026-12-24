import { useRef } from 'react';
import { TABS } from '../useHashRoute.js';

const NAMES = { live: 'Live', predict: 'Predict', chat: 'Chat', ask: 'Ask', leaderboard: 'Leaderboard' };

const ICONS = {
  live: <path d="M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M8 4.5c3 4 3 11 0 15M16 4.5c-3 4-3 11 0 15" />,
  predict: <path d="M12 3v18M5 9l7-6 7 6M5 21h14" />,
  chat: <path d="M4 5h16v11H10l-5 4v-4H4z" />,
  ask: <path d="M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0zM5 11a7 7 0 0 0 14 0M12 18v3" />,
  leaderboard: <path d="M4 21v-7h5v7M9.5 21V6h5v15M15 21v-10h5v10" />,
};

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
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            {ICONS[tab]}
          </svg>
          {NAMES[tab]}
        </button>
      ))}
    </div>
  );
}
