'use client';
import { useState } from 'react';
import { api } from '@/lib/client';
import type { User } from '@/lib/types';
import { ProfileFields, readProfile } from './profile-fields';

export function ProfileForm({ user, cities }: { user: User; cities: string[] }) {
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      await api('/api/me', 'PUT', readProfile(new FormData(event.currentTarget)));
      setNote({ ok: true, text: 'Profile saved' });
    } catch (problem) {
      setNote({ ok: false, text: (problem as Error).message });
    }
  }
  async function logOut() {
    await api('/api/auth/logout', 'POST');
    window.location.assign('/login');
  }

  return (
    <form onSubmit={save} className="grid gap-4">
      <h2 className="font-display text-xl font-bold">Your profile</h2>
      <ProfileFields user={user} cities={cities} />
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn-main">Save profile</button>
        <button type="button" className="btn-quiet" onClick={logOut}>Log out</button>
        {note && <p role="status" className={note.ok ? 'text-leaf' : 'text-mirch'}>{note.text}</p>}
      </div>
    </form>
  );
}
