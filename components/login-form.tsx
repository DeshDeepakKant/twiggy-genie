'use client';
import { useState } from 'react';
import { api } from '@/lib/client';
import { ProfileFields, readProfile } from './profile-fields';

export function LoginForm({ cities }: { cities: string[] }) {
  const [isNew, setIsNew] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const credentials = { email: form.get('email'), password: form.get('password') };
    setBusy(true);
    setError('');
    try {
      await api(isNew ? '/api/auth/signup' : '/api/auth/login', 'POST', isNew ? { ...credentials, ...readProfile(form) } : credentials);
      window.location.assign('/');
    } catch (problem) {
      setError((problem as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <label className="grid gap-1.5 font-medium">Email
        <input className="field font-normal" name="email" type="email" required autoComplete="email" />
      </label>
      <label className="grid gap-1.5 font-medium">Password
        <input className="field font-normal" name="password" type="password" required minLength={8} autoComplete={isNew ? 'new-password' : 'current-password'} />
      </label>
      {isNew && <ProfileFields cities={cities} />}
      {error && <p role="alert" className="rounded-lg bg-mirch-soft px-3 py-2 text-mirch">{error}</p>}
      <button className="btn-main" disabled={busy}>{isNew ? 'Create account' : 'Log in'}</button>
      <button type="button" className="min-h-11 font-medium text-leaf underline underline-offset-4" onClick={() => { setIsNew(!isNew); setError(''); }}>
        {isNew ? 'I already have an account' : 'Create a new account'}
      </button>
    </form>
  );
}
