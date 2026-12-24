import { teamLook } from './teamLook.js';

// A team's shield. Screen readers skip it: the name is always beside it.
export default function Crest({ team, size = 40 }) {
  const { short, color, text } = teamLook(team);
  return (
    <svg className="crest" viewBox="0 0 50 56" width={size} height={size * 1.12} aria-hidden="true">
      {/* The thin light rim keeps a dark shield visible on navy. */}
      <path d="M25 1 48 8v22c0 13-10 20-23 25C12 50 2 43 2 30V8z" fill={color} stroke="#fff8" strokeWidth="1.5" />
      <path d="M25 1 48 8v22c0 13-10 20-23 25z" fill="#0002" />
      <path d="M3 18h44v7H3z" fill={text} />
      <text x="25" y="45" textAnchor="middle" fill={text}>
        {short}
      </text>
    </svg>
  );
}
