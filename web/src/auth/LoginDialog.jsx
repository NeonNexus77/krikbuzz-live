import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';

// Log in or sign up. The browser's own <dialog> keeps the keyboard inside it,
// closes on Escape and returns focus to the button that opened it.
export default function LoginDialog({ auth }) {
  const box = useRef(null);
  const [signup, setSignup] = useState(false);
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (auth.dialog && !box.current.open) {
      setError('');
      box.current.showModal();
    }
    if (!auth.dialog && box.current.open) box.current.close();
  }, [auth.dialog]);

  async function submit(event) {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.target));
    setBusy(true);
    setError('');
    try {
      const path = signup ? '/auth/signup' : '/auth/login';
      auth.loggedIn(await api(path, { method: 'POST', body: form }));
      event.target.reset();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={box}
      onClose={(event) => {
        event.currentTarget.querySelector('form').reset(); // forget the password
        auth.close();
      }} aria-labelledby="login-title">
      <h2 id="login-title">{signup ? 'Create an account' : 'Log in'}</h2>
      <form onSubmit={submit}>
        {signup && (
          <label>
            Name shown to other fans
            <input name="name" autoComplete="nickname" maxLength="50" required />
          </label>
        )}
        <label>
          Email
          <input name="email" type="email" autoComplete="email" required autoFocus />
        </label>
        <label>
          Password
          <input
            name="password"
            type={show ? 'text' : 'password'}
            autoComplete={signup ? 'new-password' : 'current-password'}
            aria-describedby={signup ? 'password-rule' : undefined}
            required
          />
        </label>
        {signup && (
          <p id="password-rule" className="quiet">
            At least 8 characters.
          </p>
        )}
        <label className="check">
          <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />
          Show password
        </label>
        {error && (
          <p role="alert" className="problem">
            {error}
          </p>
        )}
        <button className="main" disabled={busy}>
          {busy ? 'Please wait…' : signup ? 'Sign up' : 'Log in'}
        </button>
      </form>
      <button
        type="button"
        className="link"
        onClick={() => {
          setSignup(!signup);
          setError('');
        }}
      >
        {signup ? 'I already have an account' : 'New here? Create an account'}
      </button>
      <button type="button" className="link" onClick={auth.close}>
        Cancel
      </button>
    </dialog>
  );
}
