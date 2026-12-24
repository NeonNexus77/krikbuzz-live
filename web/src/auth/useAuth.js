import { useEffect, useState } from 'react';
import { onLoginExpired } from '../api.js';

const KEY = 'krikbuzz-login';

function saved() {
  try {
    return JSON.parse(localStorage.getItem(KEY));
  } catch {
    return null;
  }
}

// Who is logged in, remembered in the browser. "ask" opens the login box and
// runs "then" after success, so the fan carries on where they were.
export function useAuth() {
  const [session, setSession] = useState(saved);
  const [dialog, setDialog] = useState(null); // { then } while the box is open
  const [notice, setNotice] = useState('');

  function keep(next) {
    setSession(next);
    try {
      if (next) localStorage.setItem(KEY, JSON.stringify(next));
      else localStorage.removeItem(KEY);
    } catch {
      // Storage can be blocked; the login then lasts until the page is closed.
    }
  }

  useEffect(() => {
    onLoginExpired(() => {
      keep(null);
      setNotice('Your login has ended. Please log in again.');
    });
  }, []);

  return {
    user: session?.user ?? null,
    token: session?.token ?? null,
    notice,
    dialog,
    ask: (then) => setDialog({ then }),
    close: () => setDialog(null),
    loggedIn(next) {
      keep(next);
      setNotice('');
      setDialog(null);
      dialog?.then?.(next.token, next.user);
    },
    logout() {
      keep(null);
      setNotice('');
    },
  };
}
