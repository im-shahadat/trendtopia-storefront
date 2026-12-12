import { useEffect, useState } from 'react';
import AdminDashboard from './AdminDashboard';

async function requestAdmin(action, fields = {}) {
  const response = await fetch('/api/admin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...fields }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || typeof data.success !== 'boolean') {
    const error = new Error(data.message || 'The dashboard service is unavailable.');
    error.status = response.status;
    throw error;
  }
  return data;
}

export default function AdminLogin({ onBackToStore }) {
  const [signedIn, setSignedIn] = useState(false);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    requestAdmin('session')
      .then(() => { if (active) setSignedIn(true); })
      .catch(error => { if (active && error.status !== 401) setMessage(error.message); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, []);

  async function login(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const { username, password } = Object.fromEntries(new FormData(form));
    setBusy(true);
    setMessage('');
    try {
      await requestAdmin('login', { username, password });
      form.reset();
      setSignedIn(true);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function save(action, payload) {
    try {
      return await requestAdmin(action, { payload });
    } catch (error) {
      if (error.status === 401 || error.status === 403) {
        setSignedIn(false);
        setMessage(error.message);
      }
      throw error;
    }
  }

  async function logout() {
    try {
      await requestAdmin('logout');
      setSignedIn(false);
      setMessage('');
    } catch (error) {
      window.alert(error.message);
    }
  }

  if (signedIn) return <AdminDashboard onBackToStore={onBackToStore} onLogout={logout} save={save} />;
  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 grid place-items-center p-4">
      <form onSubmit={login} className="w-full max-w-sm space-y-5 rounded-2xl border border-slate-800 bg-slate-900 p-6">
        <h1 className="text-xl font-bold">TrendTopia admin sign in</h1>
        <label className="block">WordPress username
          <input name="username" autoComplete="username" required className="mt-1 w-full rounded-lg bg-slate-800 p-2" />
        </label>
        <label className="block">Application password
          <input name="password" type="password" autoComplete="current-password" required aria-describedby="password-help" className="mt-1 w-full rounded-lg bg-slate-800 p-2" />
        </label>
        <p id="password-help" className="text-sm text-slate-300">Use the application password generated in your WordPress profile for this dashboard.</p>
        {message && <p role="alert" className="text-sm text-rose-300">{message}</p>}
        <button disabled={busy} className="w-full rounded-lg bg-pink-600 p-2 font-bold disabled:opacity-50">{busy ? 'Checking…' : 'Sign in'}</button>
        <button type="button" onClick={onBackToStore} className="text-sm text-slate-300">← Back to storefront</button>
      </form>
    </main>
  );
}
