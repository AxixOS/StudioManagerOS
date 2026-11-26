/**
 * The first real commands, end to end against Postgres: creating a studio,
 * changing its profile, and the whole life of an invitation.
 */
import type { Database } from '@studio/db';
import { demoPeople } from '@studio/db/local';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commands, registry } from '../src/commands.ts';
import { createKernel, createRelay, type Kernel } from '../src/kernel/index.ts';
import { asSystem, asUser, recordingSink } from '../src/testing/index.ts';
import { A, auditOf, B, codeOf, openDatabase, ownerA, ownerB, sql, staffA } from './helpers.ts';

let db: Database;
let kernel: Kernel;
const sink = recordingSink();

beforeAll(() => {
  db = openDatabase();
  kernel = createKernel({ db, registry, relay: createRelay({ db, sink }) });
});

afterAll(async () => {
  await db.close();
});

const newcomer = asUser({
  userId: demoPeople.staffA.id,
  email: demoPeople.staffA.email,
  studioId: null,
  role: null,
});

const profile = {
  name: 'Studio Lumen (demo)',
  defaultLocale: 'en',
  timeZone: 'Europe/Vienna',
  currency: 'EUR',
} as const;

describe('studio.create', () => {
  it('creates the studio, its first address and its owner in one step', async () => {
    const result = await kernel.run(
      commands.studio.create,
      { ...profile, slug: 'studio-lumen' },
      newcomer,
    );
    if (result.status !== 'done') throw new Error('expected it to run');
    const { studioId } = result.output;

    expect(
      await sql('select slug, name, time_zone, currency from studios where id = $1', [studioId]),
    ).toEqual([
      { slug: 'studio-lumen', name: profile.name, time_zone: 'Europe/Vienna', currency: 'EUR' },
    ]);
    expect(
      await sql('select host, is_primary from domains where studio_id = $1', [studioId]),
    ).toEqual([{ host: 'studio-lumen.localhost', is_primary: true }]);
    expect(await sql('select user_id, role from members where studio_id = $1', [studioId])).toEqual(
      [{ user_id: newcomer.userId, role: 'owner' }],
    );
    expect((await auditOf('studio.create')).at(-1)).toMatchObject({
      outcome: 'ok',
      studio_id: studioId,
      actor_id: newcomer.userId,
      entity_type: 'studio',
    });
    expect((await db.membershipsOf(newcomer.userId)).map((m) => m.slug)).toContain('studio-lumen');
  });

  it('refuses a slug that is taken, without saying whose it is', async () => {
    const attempt = kernel.run(
      commands.studio.create,
      { ...profile, slug: 'atelier-nord' },
      newcomer,
    );
    expect(await codeOf(attempt)).toBe('conflict:slug_taken');
    expect((await auditOf('studio.create')).at(-1)).toMatchObject({
      outcome: 'failed',
      studio_id: null,
    });
  });

  it.each([
    ['a reserved word', 'admin', 'slug_reserved'],
    ['too short', 'ab', 'slug_too_short'],
    ['not a host name', 'my_studio', 'slug_invalid'],
    ['a leading dash', '-studio', 'slug_invalid'],
  ])('refuses a slug that is %s', async (_what, slug, code) => {
    const attempt = kernel.run(commands.studio.create, { ...profile, slug }, newcomer);
    await expect(attempt).rejects.toMatchObject({
      code: 'invalid_input',
      issues: [{ path: 'slug', code }],
    });
  });

  it('has no default language, time zone or currency: each must be chosen and real', async () => {
    const attempt = kernel.run(
      commands.studio.create,
      { name: 'No settings', slug: 'no-settings' } as never,
      newcomer,
    );
    await expect(attempt).rejects.toMatchObject({ code: 'invalid_input' });
    const invented = kernel.run(
      commands.studio.create,
      { ...profile, slug: 'invented', timeZone: 'Mars/Olympus', currency: 'XYZ' },
      newcomer,
    );
    await expect(invented).rejects.toMatchObject({
      issues: [
        { path: 'timeZone', code: 'time_zone_unknown' },
        { path: 'currency', code: 'currency_unknown' },
      ],
    });
  });
});

describe('studio.get and studio.update-profile', () => {
  it('reads and changes only the studio the actor is in', async () => {
    const before = await kernel.run(commands.studio.get, {}, ownerB);
    expect(before).toMatchObject({ status: 'done', output: { slug: 'harbour-light' } });

    const changed = await kernel.run(
      commands.studio.updateProfile,
      {
        name: 'Harbour Light Studio (demo)',
        defaultLocale: 'en',
        timeZone: 'Europe/Dublin',
        currency: 'gbp',
      },
      ownerB,
    );
    expect(changed).toMatchObject({
      status: 'done',
      output: { timeZone: 'Europe/Dublin', currency: 'GBP', slug: 'harbour-light' },
    });
    expect(await sql('select time_zone from studios where id = $1', [A])).toEqual([
      { time_zone: 'Europe/Berlin' },
    ]);
  });

  it('staff may read the studio but not change it', async () => {
    expect((await kernel.run(commands.studio.get, {}, staffA)).status).toBe('done');
    const attempt = kernel.run(commands.studio.updateProfile, { ...profile }, staffA);
    expect(await codeOf(attempt)).toBe('forbidden');
  });
});

describe('inviting a colleague', () => {
  const invitee = 'kim@atelier-nord.example';
  let invitationId = '';

  it('shows a preview and sends nothing until a person approves', async () => {
    sink.events.length = 0;
    const result = await kernel.run(
      commands.member.invite,
      { email: '  Kim@Atelier-Nord.example ', role: 'staff' },
      ownerA,
    );
    if (result.status !== 'proposed') throw new Error('expected a proposal');
    expect(result.proposal.preview.facts).toEqual([
      { key: 'recipient', value: invitee },
      { key: 'role', value: 'staff' },
      { key: 'studio', value: 'Atelier Nord (demo)' },
      { key: 'validDays', value: '7' },
    ]);
    expect(await sql('select 1 from invitations where email = $1', [invitee])).toEqual([]);
    expect(sink.events).toEqual([]);

    const approved = await kernel.approve(result.proposal.id, ownerA);
    expect(approved.output).toMatchObject({ email: invitee, role: 'staff', state: 'open' });
    invitationId = (approved.output as { id: string }).id;
    expect(sink.events).toMatchObject([
      { name: 'member/invitation.created', data: { studioId: A, invitationId } },
    ]);
  });

  it('staff cannot invite', async () => {
    const attempt = kernel.run(
      commands.member.invite,
      { email: 'x@atelier-nord.example', role: 'staff' },
      staffA,
    );
    expect(await codeOf(attempt)).toBe('forbidden');
  });

  it('refuses someone who is already a member or already invited, before any preview', async () => {
    const member = kernel.run(
      commands.member.invite,
      { email: demoPeople.staffA.email, role: 'staff' },
      ownerA,
    );
    expect(await codeOf(member)).toBe('conflict:already_member');
    const again = kernel.run(commands.member.invite, { email: invitee, role: 'staff' }, ownerA);
    expect(await codeOf(again)).toBe('conflict:already_invited');
  });

  it('the jobs app loads what the email needs and records that it left', async () => {
    const jobs = asSystem('jobs', A);
    const email = await kernel.run(commands.member.invitationEmail, { invitationId }, jobs);
    expect(email).toMatchObject({
      status: 'done',
      output: {
        to: invitee,
        role: 'staff',
        studioName: 'Atelier Nord (demo)',
        inviterName: demoPeople.ownerA.name,
        locale: 'de',
        deliverable: true,
      },
    });
    await kernel.run(commands.member.markInvitationSent, { invitationId }, jobs);
    const after = await kernel.run(commands.member.invitationEmail, { invitationId }, jobs);
    expect(after).toMatchObject({ output: { deliverable: false } });
    // A person cannot use the delivery commands, and another studio's jobs cannot see it.
    expect(
      await codeOf(kernel.run(commands.member.markInvitationSent, { invitationId }, ownerA)),
    ).toBe('forbidden');
    expect(
      await codeOf(
        kernel.run(commands.member.invitationEmail, { invitationId }, asSystem('jobs', B)),
      ),
    ).toBe('not_found:invitation');
  });

  it('appears in the team list with the open invitation', async () => {
    const list = await kernel.run(commands.member.list, {}, staffA);
    if (list.status !== 'done') throw new Error('expected it to run');
    expect(list.output.members.map((member) => member.email)).toEqual([
      demoPeople.ownerA.email,
      demoPeople.staffA.email,
    ]);
    expect(list.output.invitations).toContainEqual(
      expect.objectContaining({ email: invitee, state: 'open' }),
    );
  });

  it('is emailed after all if it was withdrawn before its email went out and then restored', async () => {
    const proposed = await kernel.run(
      commands.member.invite,
      { email: 'quick@atelier-nord.example', role: 'staff' },
      ownerA,
    );
    if (proposed.status !== 'proposed') throw new Error('expected a proposal');
    const approved = await kernel.approve(proposed.proposal.id, ownerA);
    const quick = (approved.output as { id: string }).id;

    // Withdrawn at once, before the job got to it. The job then finds nothing to deliver.
    await kernel.run(commands.member.revokeInvitation, { invitationId: quick }, ownerA);
    const jobs = asSystem('jobs', A);
    const revoked = await kernel.run(
      commands.member.invitationEmail,
      { invitationId: quick },
      jobs,
    );
    expect(revoked).toMatchObject({ output: { deliverable: false } });

    sink.events.length = 0;
    await kernel.run(commands.member.restoreInvitation, { invitationId: quick }, ownerA);
    expect(sink.events).toMatchObject([
      { name: 'member/invitation.restored', data: { studioId: A, invitationId: quick } },
    ]);
    const restored = await kernel.run(
      commands.member.invitationEmail,
      { invitationId: quick },
      jobs,
    );
    expect(restored).toMatchObject({ output: { deliverable: true } });
  });

  it('is not emailed twice if it was withdrawn in the very moment its email went out', async () => {
    const proposed = await kernel.run(
      commands.member.invite,
      { email: 'moment@atelier-nord.example', role: 'staff' },
      ownerA,
    );
    if (proposed.status !== 'proposed') throw new Error('expected a proposal');
    const approved = await kernel.approve(proposed.proposal.id, ownerA);
    const moment = (approved.output as { id: string }).id;
    const jobs = asSystem('jobs', A);

    // The job finds it open and sends the email. Before it can say so, somebody withdraws.
    const loaded = await kernel.run(
      commands.member.invitationEmail,
      { invitationId: moment },
      jobs,
    );
    expect(loaded).toMatchObject({ output: { deliverable: true } });
    await kernel.run(commands.member.revokeInvitation, { invitationId: moment }, ownerA);

    // That the email left is a fact, whatever became of the invitation since. It used to be
    // refused here: the job failed, tried again after the Undo, and sent a second email.
    const marked = await kernel.run(
      commands.member.markInvitationSent,
      { invitationId: moment },
      jobs,
    );
    expect(marked).toMatchObject({ status: 'done', output: { invitationId: moment } });
    const [row] = await sql<{ sent_at: Date | null; status: string }>(
      'select sent_at, status from invitations where id = $1',
      [moment],
    );
    expect(row?.status).toBe('revoked');
    expect(row?.sent_at).not.toBeNull();

    // Put back, it has been emailed: no second fact, and nothing left to deliver.
    sink.events.length = 0;
    await kernel.run(commands.member.restoreInvitation, { invitationId: moment }, ownerA);
    expect(sink.events).toEqual([]);
    const after = await kernel.run(commands.member.invitationEmail, { invitationId: moment }, jobs);
    expect(after).toMatchObject({ output: { deliverable: false } });

    // Saying it again keeps the first time, and an invitation nobody has is still unknown.
    await kernel.run(commands.member.markInvitationSent, { invitationId: moment }, jobs);
    const [again] = await sql<{ sent_at: Date | null }>(
      'select sent_at from invitations where id = $1',
      [moment],
    );
    expect(again?.sent_at).toEqual(row?.sent_at);
    expect(
      await codeOf(kernel.run(commands.member.markInvitationSent, { invitationId: A }, jobs)),
    ).toBe('not_found:invitation');
  });

  it('can be withdrawn and restored: the Undo', async () => {
    sink.events.length = 0;
    await kernel.run(commands.member.revokeInvitation, { invitationId }, ownerA);
    expect(await sql('select status from invitations where id = $1', [invitationId])).toEqual([
      { status: 'revoked' },
    ]);
    const restored = await kernel.run(commands.member.restoreInvitation, { invitationId }, ownerA);
    expect(restored).toMatchObject({ output: { state: 'open' } });
    // Its email had already gone out, so the Undo sends nothing.
    expect(sink.events).toEqual([]);
    expect(
      await codeOf(kernel.run(commands.member.revokeInvitation, { invitationId }, staffA)),
    ).toBe('forbidden');
  });

  const kim = asUser({
    userId: demoPeople.ownerB.id,
    email: invitee,
    studioId: A,
    role: null,
  });

  it('is invisible to anyone but the invited address', async () => {
    const someoneElse = asUser({ ...kim, email: 'mallory@planted.example' });
    expect(
      await codeOf(kernel.run(commands.member.viewInvitation, { invitationId }, someoneElse)),
    ).toBe('not_found:invitation');
    expect(
      await codeOf(kernel.run(commands.member.acceptInvitation, { invitationId }, someoneElse)),
    ).toBe('not_found:invitation');
    // The right person, but looking in the wrong studio.
    expect(
      await codeOf(
        kernel.run(commands.member.viewInvitation, { invitationId }, { ...kim, studioId: B }),
      ),
    ).toBe('not_found:invitation');
  });

  it('is accepted by the invited person, who becomes a member with the invited role', async () => {
    const seen = await kernel.run(commands.member.viewInvitation, { invitationId }, kim);
    expect(seen).toMatchObject({ output: { studioName: 'Atelier Nord (demo)', role: 'staff' } });

    const joined = await kernel.run(commands.member.acceptInvitation, { invitationId }, kim);
    expect(joined).toEqual({
      status: 'done',
      output: { studioSlug: 'atelier-nord', role: 'staff' },
    });
    expect(
      await sql('select role from members where studio_id = $1 and user_id = $2', [A, kim.userId]),
    ).toEqual([{ role: 'staff' }]);
    expect(await codeOf(kernel.run(commands.member.acceptInvitation, { invitationId }, kim))).toBe(
      'conflict:invitation_accepted',
    );
  });

  it('cannot be accepted after it expired', async () => {
    const expired = await sql<{ id: string }>(
      `insert into invitations (studio_id, email, role, invited_by, expires_at)
       values ($1, 'old@atelier-nord.example', 'staff', $2, now() - interval '1 minute') returning id`,
      [A, ownerA.userId],
    );
    const late = asUser({ ...kim, email: 'old@atelier-nord.example' });
    expect(
      await codeOf(
        kernel.run(commands.member.acceptInvitation, { invitationId: expired[0]?.id ?? '' }, late),
      ),
    ).toBe('conflict:invitation_expired');
  });
});
