import { useLayoutEffect, useRef } from 'react';
import Scoreboard from '../board/Scoreboard.jsx';
import { ErrorBox, Loading } from '../parts/States.jsx';
import AskTab from '../tabs/AskTab.jsx';
import ChatTab from '../tabs/ChatTab.jsx';
import LeaderboardTab from '../tabs/LeaderboardTab.jsx';
import LiveTab from '../tabs/LiveTab.jsx';
import PredictTab from '../tabs/PredictTab.jsx';
import Tabs from '../tabs/Tabs.jsx';

export default function LiveMatchScreen({ live, auth, tab, ask, chat }) {
  const { state, status, reconnects, news } = live;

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
      {!state && status === 'error' && <ErrorBox retry={live.retry} />}
      {!state && status !== 'error' && <Loading rows={6} />}
      {state && (
        <>
          <Scoreboard balls={state.balls} teams={state.teams} status={status} compact={tab !== 'live'} />
          <p className="quiet simulated">A simulated match between invented teams.</p>
          <Tabs current={tab} />
          <div id="tab-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
            {tab === 'live' && <LiveTab state={state} auth={auth} />}
            {tab === 'predict' && (
              <PredictTab
                state={state}
                auth={auth}
                refreshKey={reconnects}
                connected={status === 'live'}
              />
            )}
            {tab === 'chat' && <ChatTab live={state.chat} auth={auth} refreshKey={reconnects} chat={chat} />}
            {tab === 'ask' && <AskTab {...ask} />}
            {tab === 'leaderboard' && (
              <LeaderboardTab auth={auth} boardVersion={state.boardVersion} refreshKey={reconnects} />
            )}
          </div>
        </>
      )}
      {/* Always here, so screen readers are listening before the first news. */}
      <p className="hidden" aria-live="polite">
        {news}
      </p>
    </>
  );
}
