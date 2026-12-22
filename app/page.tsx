import { Genie } from '@/components/genie';
import { usuals } from '@/lib/agent/memory';
import { pageUser } from '@/lib/current-user';

export default async function Home() {
  const user = await pageUser();
  const [usual] = await usuals(user);
  return <Genie user={user} usual={usual?.name ?? null} />;
}
