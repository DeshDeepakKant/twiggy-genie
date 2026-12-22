import Link from 'next/link';
import { ConnectAssistant } from '@/components/connect-assistant';
import { ProfileForm } from '@/components/profile-form';
import { pageUser } from '@/lib/current-user';
import { listCities } from '@/lib/users';

export default async function SettingsPage() {
  const user = await pageUser();
  return (
    <main className="mx-auto grid max-w-2xl gap-10 px-5 py-8">
      <header className="flex items-baseline justify-between">
        <h1 className="font-display text-3xl font-bold">Settings</h1>
        <Link href="/" className="font-medium text-leaf underline underline-offset-4">Back to chat</Link>
      </header>
      <ProfileForm user={user} cities={await listCities()} />
      <ConnectAssistant />
    </main>
  );
}
