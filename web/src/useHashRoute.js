import { useEffect, useState } from 'react';

export const TABS = ['live', 'predict', 'chat', 'ask', 'leaderboard'];

// "#/match/demo/chat" is the chat tab of the live match. A plain hash needs no
// router library and no server support, and the Back button works.
export function parseRoute(hash) {
  const [first, id, tab] = hash.replace(/^#\/?/, '').split('/');
  if (!first) return { screen: 'matches' };
  if (first !== 'match' || !id) return { screen: 'missing' };
  if (id === 'demo') {
    if (tab && !TABS.includes(tab)) return { screen: 'missing' };
    return { screen: 'live', tab: tab || 'live' };
  }
  return /^demo-\d+$/.test(id) && !tab ? { screen: 'finished', id } : { screen: 'missing' };
}

export function useHashRoute() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const changed = () => setHash(location.hash);
    addEventListener('hashchange', changed);
    return () => removeEventListener('hashchange', changed);
  }, []);
  return parseRoute(hash);
}
