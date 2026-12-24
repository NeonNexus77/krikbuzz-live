import { useEffect, useRef, useState } from 'react';
import LoginDialog from './auth/LoginDialog.jsx';
import { useAuth } from './auth/useAuth.js';
import { useChatOutbox } from './chat/useChatOutbox.js';
import { useLiveMatch } from './live/useLiveMatch.js';
import FinishedMatchScreen from './screens/FinishedMatchScreen.jsx';
import LiveMatchScreen from './screens/LiveMatchScreen.jsx';
import MatchesScreen from './screens/MatchesScreen.jsx';
import NotFound from './screens/NotFound.jsx';
import { useHashRoute } from './useHashRoute.js';
import { useSessionList } from './useSessionList.js';

export default function App() {
  const route = useHashRoute();
  const auth = useAuth();
  const [answers, setAnswers] = useSessionList('krikbuzz-answers'); // Ask answers
  const [asking, setAsking] = useState(false); // a question is on its way
  const [question, setQuestion] = useState(''); // typed in Ask, not yet sent
  const chat = useChatOutbox(); // here, so a change of screen loses no text
  const main = useRef(null);
  const screen = route.screen + (route.id ?? '');
  const shown = useRef(screen);

  // After moving to another screen, put keyboard and screen reader users at its
  // heading. Not on the first load, and not when only the tab changes.
  useEffect(() => {
    if (shown.current === screen) return;
    shown.current = screen;
    scrollTo(0, 0);
    main.current.querySelector('h1')?.focus();
  }, [screen]);

  return (
    <>
      <header>
        <a href="#/" className="name">
          Krikbuzz Live
        </a>
        {auth.user ? (
          <span className="who">
            <span>{auth.user.name}</span>
            <button type="button" className="plain" onClick={auth.logout}>
              Log out
            </button>
          </span>
        ) : (
          <button type="button" className="plain" onClick={() => auth.ask()}>
            Log in
          </button>
        )}
      </header>
      {auth.notice && (
        <p role="status" className="notice">
          {auth.notice}
        </p>
      )}
      <main ref={main} className={mainClass(route)}>
        {route.screen === 'finished' && <FinishedMatchScreen key={route.id} id={route.id} />}
        {route.screen === 'missing' && <NotFound />}
        {(route.screen === 'matches' || route.screen === 'live') && (
          <Current route={route} auth={auth} ask={{ answers, setAnswers, waiting: asking, setWaiting: setAsking, question, setQuestion }} chat={chat} />
        )}
      </main>
      <LoginDialog auth={auth} />
    </>
  );
}

// "fill" makes the chat take exactly the height that is left on a phone.
function mainClass({ screen, tab }) {
  if (screen !== 'live') return '';
  return tab === 'chat' ? 'with-tabs fill' : 'with-tabs';
}

// The two screens that follow the live match share one connection.
function Current({ route, auth, ask, chat }) {
  const live = useLiveMatch();
  return route.screen === 'live' ? (
    <LiveMatchScreen live={live} auth={auth} tab={route.tab} ask={ask} chat={chat} />
  ) : (
    <MatchesScreen live={live} />
  );
}
