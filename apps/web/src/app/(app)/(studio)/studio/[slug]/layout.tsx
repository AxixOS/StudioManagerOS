import { StudioShell } from '@/features/shell/studio-shell.tsx';
import { requireMember } from '@/server/session.ts';

/**
 * Every page of a studio's admin sits under this layout, so every one of them
 * starts with the same guard: signed in, and a member of the studio named in
 * the address. Anyone else gets "not found".
 */
export default async function StudioLayout({ children, params }: LayoutProps<'/studio/[slug]'>) {
  const { slug } = await params;
  const { person, membership, memberships } = await requireMember(slug);
  return (
    <StudioShell membership={membership} memberships={memberships} person={person}>
      {children}
    </StudioShell>
  );
}
