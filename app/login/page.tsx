import { LoginForm } from '@/components/login-form';
import { listCities } from '@/lib/users';

export const dynamic = 'force-dynamic';

export default async function LoginPage() {
  return (
    <main className="mx-auto grid min-h-dvh max-w-md content-center gap-8 px-5 py-10">
      <header>
        <p className="font-display text-xl font-bold text-leaf">Twiggy Genie</p>
        <h1 className="mt-3 font-display text-4xl leading-tight font-bold text-balance">Say what you’re craving. Genie orders it.</h1>
      </header>
      <LoginForm cities={await listCities()} />
    </main>
  );
}
