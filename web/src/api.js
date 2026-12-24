// Every call to our server goes through here, so that all of them have a time
// limit and fail in the same way: an Error with "status" and "retryAfter".

const TIME_LIMIT_MS = 10_000;

let onExpired = () => {};
// Called when the server no longer accepts our login.
export const onLoginExpired = (listener) => (onExpired = listener);

function failure(message, status = 0, retryAfter = 0) {
  return Object.assign(new Error(message), { status, retryAfter });
}

export async function api(path, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (body) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;

  let response;
  let data;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers,
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(TIME_LIMIT_MS),
    });
    data = await response.json();
  } catch {
    if (!response || response.ok) {
      throw failure('Could not reach the server. Check your connection and try again.');
    }
    data = {}; // an error page that is not ours, for example from the host
  }
  if (response.ok) return data;

  if (response.status === 401 && token) onExpired();
  const retryAfter = Number(response.headers.get('retry-after')) || 0;
  throw failure(data.error ?? 'Something went wrong', response.status, retryAfter);
}
