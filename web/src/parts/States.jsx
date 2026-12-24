// The loading, empty and error states that every screen uses.

// Grey bars of the size of what is coming, so nothing jumps when it arrives.
export function Loading({ rows = 3 }) {
  return (
    <div role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="placeholder" />
      ))}
    </div>
  );
}

export function ErrorBox({ error, retry }) {
  return (
    <div role="alert" className="notice">
      <p>{error?.message ?? 'Could not load this.'}</p>
      <button type="button" className="main" onClick={retry}>
        Try again
      </button>
    </div>
  );
}

export function Empty({ children }) {
  return <p className="notice quiet">{children}</p>;
}
