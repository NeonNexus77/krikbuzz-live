import { useEffect, useState } from 'react';

// A list that survives a reload of this browser tab, and no longer: it is kept
// in sessionStorage, newest first, at most "limit" long. Storage can be blocked
// or full, and then the list simply lives until the page is left.
export function useSessionList(key, limit = 20) {
  const [list, setList] = useState(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(key));
      return Array.isArray(saved) ? saved.slice(0, limit) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      sessionStorage.setItem(key, JSON.stringify(list.slice(0, limit)));
    } catch {
      // see above
    }
  }, [list]);

  return [list, setList];
}
