import { useLayoutEffect, useRef } from 'react';
import Scoreboard from '../board/Scoreboard.jsx';
import { NothingSaved, StaleBanner } from '../parts/Stale.jsx';
import { ErrorBox, Loading } from '../parts/States.jsx';
import AskTab from '../tabs/AskTab.jsx';
import ChatTab from '../tabs/ChatTab.jsx';
import LeaderboardTab from '../tabs/LeaderboardTab.jsx';
import LiveTab from '../tabs/LiveTab.jsx';
import PredictTab from '../tabs/PredictTab.jsx';
import Tabs from '../tabs/Tabs.jsx';

const NEEDS_INTERNET = {
  predict: 'Predictions need the internet.',
  chat: 'Fan chat needs the internet. What you typed is kept.',
  ask: 'Ask the match needs the internet. What you typed is kept.',
  leaderboard: 'The leaderboard needs the internet.',
};

export default function LiveMatchScreen({ live, auth, tab, ask, chat }) {
  const { state, status, stale, reconnects, news, cheer } = live;
  const connectedTab = stale ? null : tab; // the tabs that need the server

  // A new tab starts at the top: the old scroll position means nothing in it.
  const shownTab = useRef(tab);
  useLayoutEffect(() => {
    if (shownTab.current !== tab) scrollTo(0, 0);
    shownTab.current = tab;
  }, [tab]);

  return (
    <>
      <h1 className="hidden" tabIndex="-1">
        Live match
      </h1>
      {!state && status === 'error' &&
        (stale ? <NothingSaved why={stale.why} retry={live.retry} /> : <ErrorBox retry={live.retry} />)}
      {!state && status !== 'error' && <Loading rows={6} />}
      {state && (
        <>
          {stale && <StaleBanner stale={stale} />}
          <Scoreboard
            balls={state.balls}
            teams={state.teams}
            status={status}
            compact={tab !== 'live'}
            cheer={cheer}
          />
          {tab === 'live' && <Simulated />}
          <Tabs current={tab} />
          <div id="tab-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
            {tab === 'live' && <LiveTab state={state} auth={auth} stale={stale} />}
            {stale && tab !== 'live' && <p className="notice">{NEEDS_INTERNET[tab]}</p>}
            {connectedTab === 'predict' && (
              <PredictTab
                state={state}
                auth={auth}
                refreshKey={reconnects}
                connected={status === 'live'}
              />
            )}
            {connectedTab === 'chat' && <ChatTab live={state.chat} auth={auth} refreshKey={reconnects} chat={chat} />}
            {connectedTab === 'ask' && <AskTab {...ask} />}
            {connectedTab === 'leaderboard' && (
              <LeaderboardTab auth={auth} boardVersion={state.boardVersion} refreshKey={reconnects} />
            )}
          </div>
          {tab !== 'live' && <Simulated />}
        </>
      )}
      {/* Always here, so screen readers are listening before the first news. */}
      <p className="hidden" aria-live="polite">
        {news}
      </p>
    </>
  );
}

// Under the score on the Live tab, and below the content on the other tabs.
function Simulated() {
  return <p className="quiet simulated">A simulated match between invented teams.</p>;
}
