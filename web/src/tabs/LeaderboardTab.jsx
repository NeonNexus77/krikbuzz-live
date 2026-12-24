import { api } from '../api.js';
import { Empty, ErrorBox, Loading } from '../parts/States.jsx';
import { useLoad } from '../useLoad.js';

const SHOWN = 20;

export default function LeaderboardTab({ auth, boardVersion, refreshKey }) {
  const { token } = auth;
  // The socket says when the board changed; then it is read again.
  const board = useLoad(
    () => api('/matches/demo/leaderboard', { token }),
    `${token} ${boardVersion} ${refreshKey}`,
  );
  const rows = board.data?.leaderboard.slice(0, SHOWN) ?? [];
  const me = token ? board.data?.me : null;
  const outside = me && !rows.some((row) => row.userId === me.userId);

  return (
    <>
      <h2>Leaderboard</h2>
      <p className="quiet">Prediction points from all matches. Updates after each over.</p>
      {board.error && !board.data && <ErrorBox error={board.error} retry={board.retry} />}
      {!board.data && !board.error && <Loading rows={5} />}
      {board.data && rows.length === 0 && (
        <Empty>No points yet. Make a pick in the Predict tab to be first.</Empty>
      )}
      {rows.length > 0 && (
        <table className="ranks">
          <caption className="hidden">Leaderboard</caption>
          <thead>
            <tr>
              <th scope="col">Rank</th>
              <th scope="col">Name</th>
              <th scope="col">Points</th>
              <th scope="col">Correct</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <Row key={row.userId} row={row} mine={row.userId === me?.userId} />
            ))}
            {outside && <Row row={me} mine pinned />}
          </tbody>
        </table>
      )}
    </>
  );
}

function Row({ row, mine, pinned }) {
  return (
    <tr className={`${mine ? 'own' : ''} ${pinned ? 'pinned' : ''}`}>
      <td>{row.rank}</td>
      <th scope="row">
        {row.name}
        {mine && <small>You</small>}
      </th>
      <td>{row.points}</td>
      <td>{row.correct}</td>
    </tr>
  );
}
