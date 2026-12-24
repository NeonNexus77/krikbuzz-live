// A pretend Google on this computer, so no test calls the real one.
import { once } from 'node:events';
import { createServer } from 'node:http';

// Sends "value" as the model's JSON answer.
export const answers = (value) => (res) =>
  res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }] }));
export const says = (text, finishReason) => (res) =>
  res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason }] }));
export const status = (code) => (res) => res.writeHead(code).end('{}');
export const hangs = () => {};

export async function startFakeGoogle() {
  const fake = { requests: [], respond: status(500) };
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const request = { url: req.url, headers: req.headers, body: JSON.parse(body) };
      fake.requests.push(request);
      fake.respond(res, request);
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  fake.url = `http://127.0.0.1:${server.address().port}/generate`;
  fake.close = () => {
    server.closeAllConnections();
    server.close();
  };
  return fake;
}

export const promptOf = (request) => request.body.contents[0].parts[0].text;

// A good answer to the commentary request. Every line starts with "Lovely", so
// a test can see where the AI's words turn up.
export function commentaryAnswer(prompt) {
  // The second try has no FACTS.
  const [balls, facts = []] = prompt.split('BALLS: ')[1].split('\n\nFACTS: ').map((t) => JSON.parse(t));
  const lines = balls.map(({ i, batter, bowler, happened }) => {
    const out = /WICKET: (.+?) is out/.exec(happened)?.[1];
    // The checker wants byes to be called byes.
    const bye = /leg bye/.test(happened) ? ', a leg bye' : /bye/.test(happened) ? ', a bye' : '';
    const line = out ? `Lovely moment, ${out} is out${bye}.` : `Lovely moment as ${bowler} meets ${batter}${bye}.`;
    return { i, line };
  });
  return { lines, highlights: facts.map((fact) => `Great, ${fact}`) };
}

export const writesCommentary = (res, request) =>
  answers(commentaryAnswer(promptOf(request)))(res);
