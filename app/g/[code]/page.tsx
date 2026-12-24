import type { Metadata } from 'next';
import { GroupMenu } from '@/components/group-menu';

export const metadata: Metadata = { title: 'Group order on Twiggy' };

/** The share link. Open to anyone who has it. */
export default async function GroupPage({ params }: { params: Promise<{ code: string }> }) {
  return <GroupMenu code={(await params).code} />;
}
