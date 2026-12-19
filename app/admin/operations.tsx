'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { ArrowUpRight, LockKeyhole, LogOut } from 'lucide-react';
import { errorCode, weddingRequest } from '@/lib/browser';
import { canManageCheckIns, type Role } from '@/lib/wedding';
import Dashboard from './dashboard';
import Scanner from './scanner';

export default function Operations({ area }: { area: 'admin' | 'scan' }) {
  const [role, setRole] = useState<Role | null>(null);
  const [checked, setChecked] = useState(false);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    weddingRequest<{ role: Role }>('session', undefined, controller.signal).then((data) => {
      setRole(data.role);
    }).catch((error) => {
      if (!controller.signal.aborted && errorCode(error) !== 'unauthorized') {
        setNotice('The wedding service is unavailable. Try again shortly.');
      }
    }).finally(() => {
      if (!controller.signal.aborted) setChecked(true);
    });
    return () => controller.abort();
  }, []);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setNotice('');
    const form = new FormData(event.currentTarget);
    try {
      const data = await weddingRequest<{ role: Role }>('login', {
        email: form.get('email'), password: form.get('password'),
      });
      setRole(data.role);
    } catch (error) {
      const code = errorCode(error);
      setNotice(code === 'credentials' ? 'Sign-in failed. Check your email and password.' :
        code === 'rate' ? 'Too many sign-in attempts. Try again shortly.' : 'The wedding service is unavailable. Try again shortly.');
    } finally {
      setPending(false);
    }
  }

  async function logout() {
    setPending(true);
    setNotice('');
    try {
      await weddingRequest('logout', {});
      setRole(null);
    } catch {
      setNotice('Sign-out could not be completed. Try again.');
    } finally {
      setPending(false);
    }
  }

  return <main className="operations" dir="ltr" lang="en">
    <header className="ops-header">
      <a href="/" className="ops-brand">Wedding Invitation <ArrowUpRight size={15} /></a>
      {role && <button className="button secondary" onClick={logout} disabled={pending}><LogOut size={16} />Sign out</button>}
    </header>
    <div className="ops-shell">
      {!checked ? <p role="status">Checking sign-in…</p> : !role ? <section className="ops-card login-card">
        <LockKeyhole size={24} />
        <h1>{area === 'admin' ? 'Staff sign-in' : 'Scanner sign-in'}</h1>
        <form className="field-stack" onSubmit={login}>
          <label>Email<input name="email" required type="email" autoComplete="username" /></label>
          <label>Password<input name="password" required type="password" autoComplete="current-password" /></label>
          <button className="button primary" disabled={pending}>{pending ? 'Signing in…' : 'Sign in'}</button>
        </form>
      </section> : area === 'scan' ? <Scanner role={role} /> : canManageCheckIns(role) ? <Dashboard isAdmin={role === 'admin'} /> :
        <section className="ops-card login-card">
          <h1>Account access</h1><p>This account is assigned to the scanner.</p>
          <a href="/scan" className="button primary">Open scanner</a>
        </section>}
      {notice && <p className="ops-notice" role="alert">{notice}</p>}
    </div>
  </main>;
}
