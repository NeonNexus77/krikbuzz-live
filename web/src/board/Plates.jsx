// A number as on a hand-painted scoreboard: one tile per digit on its hook.
// The key makes a changed digit a new tile, so it can be animated.
export default function Plates({ value, big }) {
  return (
    <span className={big ? 'plates big' : 'plates'}>
      <span className="hidden">{value}</span>
      {[...String(value)].map((digit, i) => (
        <span key={i} className={digit === '.' ? 'dot' : 'plate'} aria-hidden="true">
          {digit}
        </span>
      ))}
    </span>
  );
}
