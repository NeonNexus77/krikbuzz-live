import { useCallback, useEffect, useState } from 'react';

// Runs "load" on the first render and whenever "key" changes. Old data stays on
// screen while new data loads, so nothing jumps.
export function useLoad(load, key) {
  const [state, setState] = useState({ data: null, error: null });
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let wanted = true; // a slow answer to an old question is thrown away
    load()
      .then((data) => wanted && setState({ data, error: null }))
      .catch((error) => wanted && setState((old) => ({ data: old.data, error })));
    return () => (wanted = false);
  }, [key, tries]);

  const retry = useCallback(() => setTries((n) => n + 1), []);
  return { ...state, retry };
}
