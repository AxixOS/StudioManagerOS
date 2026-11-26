import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@studio/ui/card';
import type { Metadata } from 'next';
import { getFormatter, getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { InviteColleague } from '@/features/members/invite-colleague.tsx';
import { WithdrawInvitation } from '@/features/members/withdraw-invitation.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('members.title') };
}

const cell = 'px-4 py-3 text-left align-middle';

export default async function TeamPage({ params }: PageProps<'/studio/[slug]/setup/team'>) {
  const { slug } = await params;
  const { actor, membership, person } = await requireMember(slug);
  const [list, studio] = await Promise.all([
    getKernel().run(commands.member.list, {}, actor),
    getKernel().run(commands.studio.get, {}, actor),
  ]);
  if (list.status !== 'done' || studio.status !== 'done') notFound();
  const { members, invitations } = list.output;

  const t = await getTranslations();
  const format = await getFormatter();
  const day = (iso: string): string =>
    format.dateTime(new Date(iso), { dateStyle: 'medium', timeZone: studio.output.timeZone });
  const mayInvite = roleCan(membership.role, 'members:invite');
  const mayManage = roleCan(membership.role, 'members:manage');

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="grid gap-2">
          <h1 className="text-3xl font-semibold tracking-tight">{t('members.heading')}</h1>
          <p className="text-muted-foreground">{t('members.intro', { studio: membership.name })}</p>
        </div>
        {mayInvite && <InviteColleague slug={slug} />}
      </div>

      <Card aria-labelledby="members-heading">
        <CardHeader>
          <CardTitle id="members-heading">{t('members.list.heading')}</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto px-2">
          <table className="w-full text-sm">
            <thead className="text-muted-foreground">
              <tr>
                <th scope="col" className={cell}>
                  {t('members.list.name')}
                </th>
                <th scope="col" className={cell}>
                  {t('members.list.email')}
                </th>
                <th scope="col" className={cell}>
                  {t('members.list.role')}
                </th>
              </tr>
            </thead>
            <tbody>
              {members.map((member) => (
                <tr key={member.id} className="border-t">
                  <td className={cell}>
                    <span className="font-medium">
                      {member.name.trim() === '' ? t('members.list.noName') : member.name}
                    </span>
                    {member.userId === person.id && (
                      <Badge className="ml-2">{t('members.list.you')}</Badge>
                    )}
                  </td>
                  <td className={cell}>{member.email}</td>
                  <td className={cell}>{t(`shell.roles.${member.role}`)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card aria-labelledby="invitations-heading">
        <CardHeader>
          <CardTitle id="invitations-heading">{t('members.invitations.heading')}</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto px-2">
          {invitations.length === 0 ? (
            <p className="px-4 text-sm text-muted-foreground">{t('members.invitations.none')}</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-muted-foreground">
                <tr>
                  <th scope="col" className={cell}>
                    {t('members.list.email')}
                  </th>
                  <th scope="col" className={cell}>
                    {t('members.list.role')}
                  </th>
                  <th scope="col" className={cell}>
                    {t('members.invitations.status')}
                  </th>
                  <th scope="col" className={cell} />
                </tr>
              </thead>
              <tbody>
                {invitations.map((invitation) => (
                  <tr key={invitation.id} className="border-t">
                    <td className={`${cell} font-medium`}>{invitation.email}</td>
                    <td className={cell}>{t(`shell.roles.${invitation.role}`)}</td>
                    <td className={cell}>
                      {invitation.state === 'expired' ? (
                        <Badge tone="warning">{t('members.invitations.expired')}</Badge>
                      ) : invitation.sentAt === null ? (
                        <Badge>{t('members.invitations.sending')}</Badge>
                      ) : (
                        <Badge tone="success">{t('members.invitations.sent')}</Badge>
                      )}
                      <span className="ml-2 text-muted-foreground">
                        {t('members.invitations.validUntil', { date: day(invitation.expiresAt) })}
                      </span>
                    </td>
                    <td className={`${cell} text-right`}>
                      {mayManage && (
                        <WithdrawInvitation
                          slug={slug}
                          invitationId={invitation.id}
                          email={invitation.email}
                        />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
