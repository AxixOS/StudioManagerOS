/**
 * Rows for the isolation tests: something in EVERY table that carries a studio,
 * for both demo studios, plus platform rows (no studio) in each shared table.
 * A table added later fails "the fixture is meaningful" until it has rows here.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { queries, type Database } from '../src/index.ts';
import { demoStudios } from '../src/local/index.ts';
import { fixtureAssistant, fixtureMcpCalls } from './fixture-assistant.ts';
import { fixtureContracts } from './fixture-contracts.ts';
import { fixtureMessages } from './fixture-messages.ts';
import { fixtureMigration } from './fixture-migration.ts';
import { fixtureWriting } from './fixture-writing.ts';
import { fixtureGalleries } from './fixture-galleries.ts';
import { fixtureInvoice } from './fixture-invoicing.ts';

const inAWeek = (): Date => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

export const PLATFORM_FIXTURE = {
  outboxEvent: 'fixture/platform-event',
  auditAction: 'fixture.platform',
  sandboxSubject: 'Platform fixture message',
  signInAddress: 'someone@fixture.example',
} as const;

export async function seedIsolationFixture(db: Database): Promise<void> {
  for (const studio of Object.values(demoStudios)) {
    const owner = studio.team[0].person;
    await db.withStudio(studio.id, async (tx) => {
      await queries.outbox.insertOutboxEvent(tx, {
        studioId: studio.id,
        eventName: 'fixture/studio-event',
        payload: { studioId: studio.id },
      });
      await queries.members.insertInvitation(tx, {
        studioId: studio.id,
        email: `invited@${studio.slug}.example`,
        role: 'staff',
        invitedBy: owner.id,
        expiresAt: inAWeek(),
      });
      await queries.proposals.insertProposal(tx, {
        studioId: studio.id,
        command: 'fixture.command',
        input: { note: studio.slug },
        inputHash: 'fixture',
        preview: { facts: [] },
        requestedByType: 'user',
        requestedById: owner.id,
        door: 'ui',
        expiresAt: inAWeek(),
      });
      await queries.site.saveSiteLook(tx, {
        studioId: studio.id,
        layout: 'classic',
        palette: 'fixture',
        now: new Date(),
      });
      const page = await queries.site.insertPage(tx, {
        studioId: studio.id,
        groupId: studio.id,
        locale: 'en',
        path: '/fixture',
        navOrder: null,
      });
      const fixtureVersion = await queries.site.insertPageVersion(tx, {
        studioId: studio.id,
        pageId: page.id,
        version: 1,
        schemaVersion: 1,
        title: `Fixture page of ${studio.slug}`,
        seoTitle: null,
        seoDescription: null,
        blocks: [],
        createdByType: 'user',
        createdById: owner.id,
      });
      await queries.pageDrafts.insertPageDraft(tx, {
        studioId: studio.id,
        pageId: page.id,
        document: { title: `Working copy of ${studio.slug}` },
        updatedByType: 'user',
        updatedById: owner.id,
        now: new Date(),
      });
      await queries.pageSchedules.insertPageSchedule(tx, {
        studioId: studio.id,
        pageId: page.id,
        versionId: fixtureVersion.id,
        publishAt: new Date(Date.now() + 86_400_000),
        createdByType: 'user',
        createdById: owner.id,
      });
      await queries.redirects.insertRedirect(tx, {
        studioId: studio.id,
        fromPath: '/old-fixture',
        toPath: '/fixture',
        reason: 'added',
        createdByType: 'user',
        createdById: owner.id,
      });
      const assetId = randomUUID();
      await queries.media.insertAsset(tx, {
        id: assetId,
        studioId: studio.id,
        publicId: randomBytes(16).toString('hex'),
        fileName: `fixture-of-${studio.slug}.jpg`,
        contentType: 'image/jpeg',
        byteSize: 1024,
        originalKey: `studios/${studio.id}/assets/${assetId}/original`,
        createdByType: 'user',
        createdById: owner.id,
      });
      await queries.ai.insertAiUsage(tx, {
        studioId: studio.id,
        purpose: 'fixture.purpose',
        payer: 'platform',
        model: 'fake',
        inputTokens: 10,
        outputTokens: 5,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        costMicroUsd: 0,
        latencyMs: 1,
        outcome: 'ok',
      });
      const run = await queries.onboarding.insertRun(tx, {
        studioId: studio.id,
        sourceUrl: `https://${studio.slug}.example/`,
        createdByType: 'user',
        createdById: owner.id,
        now: new Date(),
      });
      await queries.onboarding.appendEvent(tx, {
        studioId: studio.id,
        runId: run.id,
        code: 'fixture',
        facts: {},
      });
      await queries.onboarding.insertReadPages(tx, [
        {
          studioId: studio.id,
          runId: run.id,
          url: `https://${studio.slug}.example/`,
          title: `Fixture of ${studio.slug}`,
          text: 'fixture',
        },
      ]);
      await queries.offer.insertService(tx, {
        studioId: studio.id,
        name: `Fixture service of ${studio.slug}`,
        description: null,
        price: null,
        createdByType: 'user',
        createdById: owner.id,
        now: new Date(),
      });
      await queries.offer.insertLeadSource(tx, {
        studioId: studio.id,
        name: `Fixture source of ${studio.slug}`,
        now: new Date(),
      });
      const now = new Date();
      const company = await queries.clients.insertCompany(tx, {
        studioId: studio.id,
        name: `Fixture company of ${studio.slug}`,
        vatId: null,
        email: null,
        phone: null,
        street: null,
        postcode: null,
        city: null,
        country: null,
        notes: 'internal fixture note',
        now,
      });
      const imported = await queries.clients.insertImport(tx, {
        studioId: studio.id,
        counts: { added: 1, matched: 0, skipped: 0 },
        importedByType: 'user',
        importedById: owner.id,
        now,
      });
      const person = {
        lastName: 'Fixture',
        email: null,
        emailKey: null,
        phone: null,
        phoneKey: null,
        street: null,
        postcode: null,
        city: null,
        country: null,
        companyId: company.id,
        leadSourceId: null,
        notes: null,
        createdByType: 'user',
        createdById: owner.id,
        now,
      };
      const client = await queries.clients.insertClient(tx, {
        ...person,
        studioId: studio.id,
        firstName: `Client of ${studio.slug}`,
        importId: imported.id,
      });
      const twin = await queries.clients.insertClient(tx, {
        ...person,
        studioId: studio.id,
        firstName: `Twin of ${studio.slug}`,
      });
      await queries.clients.insertMerge(tx, {
        studioId: studio.id,
        survivorId: client.id,
        mergedId: twin.id,
        survivorBefore: { ...person, firstName: client.firstName },
        moved: { leads: [] },
        mergedByType: 'user',
        mergedById: owner.id,
        now,
      });
      await queries.leads.insertLead(tx, {
        studioId: studio.id,
        form: 'contact',
        suspect: false,
        name: `Enquirer of ${studio.slug}`,
        email: `enquirer@${studio.slug}.example`,
        emailKey: `enquirer@${studio.slug}.example`,
        phone: null,
        companyName: null,
        message: 'fixture message',
        preferredDate: null,
        pagePath: '/contact',
        campaign: null,
        leadSourceId: null,
        createdByType: 'visitor',
        createdById: 'anonymous',
        now,
      });
      await queries.leads.insertLeadBlock(tx, {
        studioId: studio.id,
        kind: 'domain',
        value: `blocked-by-${studio.slug}.example`,
        now,
      });
      await queries.leads.insertFormSend(tx, { studioId: studio.id, sender: 'fixture', now });
      const bookingType = await queries.booking.insertBookingType(tx, {
        studioId: studio.id,
        name: `Fixture session of ${studio.slug}`,
        description: null,
        durationMinutes: 60,
        bufferBeforeMinutes: 0,
        bufferAfterMinutes: 0,
        noticeMinutes: 1440,
        horizonDays: 90,
        dailyCap: null,
        stepMinutes: 60,
        location: null,
        amountMinor: null,
        currency: null,
        cancelUntilHours: 48,
        bookable: true,
        now,
      });
      await queries.booking.replaceOpeningHours(tx, studio.id, [
        { weekday: 1, startMinute: 540, endMinute: 1020 },
      ]);
      await queries.booking.insertBlockedTime(tx, {
        studioId: studio.id,
        startsAt: new Date('2026-12-24T00:00:00Z'),
        endsAt: new Date('2026-12-27T00:00:00Z'),
        note: 'internal fixture note',
        now,
      });
      await queries.booking.insertAppointment(tx, {
        studioId: studio.id,
        bookingTypeId: bookingType.id,
        clientId: client.id,
        leadId: null,
        title: `Fixture appointment of ${studio.slug}`,
        startsAt: new Date('2026-12-01T09:00:00Z'),
        endsAt: new Date('2026-12-01T10:00:00Z'),
        location: null,
        notes: null,
        source: 'manual',
        manageTokenHash: `fixture-${studio.slug}`,
        createdByType: 'user',
        createdById: owner.id,
        now,
      });
      await queries.booking.saveCalendarConnection(tx, {
        studioId: studio.id,
        sealedCode: 'fixture-sealed-code',
        redirectUri: 'http://localhost/fixture',
        connectedBy: owner.id,
        now,
      });
      await queries.booking.replaceCalendarBusy(
        tx,
        studio.id,
        [{ start: '2026-12-02T09:00:00.000Z', end: '2026-12-02T10:00:00.000Z' }],
        now,
      );
      await fixtureInvoice(tx, {
        studioId: studio.id,
        slug: studio.slug,
        clientId: client.id,
        ownerId: owner.id,
        now,
      });
      await fixtureGalleries(tx, {
        studioId: studio.id,
        slug: studio.slug,
        clientId: client.id,
        ownerId: owner.id,
        now,
      });
      await fixtureContracts(tx, {
        studioId: studio.id,
        slug: studio.slug,
        clientId: client.id,
        ownerId: owner.id,
        now,
      });
      await fixtureMessages(tx, {
        studioId: studio.id,
        slug: studio.slug,
        clientId: client.id,
        ownerId: owner.id,
        now,
      });
      await fixtureWriting(tx, { studioId: studio.id, pageId: page.id, ownerId: owner.id, now });
      // The approval a run cites is any proposal's id: the run keeps it, nothing refers to it.
      await fixtureMigration(tx, {
        studioId: studio.id,
        ownerId: owner.id,
        clientId: client.id,
        approvalId: owner.id,
        now,
      });
      await fixtureAssistant(tx, { studioId: studio.id, ownerId: owner.id, now });
      await fixtureMcpCalls(tx, { studioId: studio.id, ownerId: owner.id, now });
      await queries.sandbox.insertSandboxMessage(tx, {
        studioId: studio.id,
        template: 'fixture',
        toAddress: `client@${studio.slug}.example`,
        fromAddress: 'no-reply@fixture.example',
        subject: `Fixture for ${studio.slug}`,
        html: '<p>fixture</p>',
        text: 'fixture',
      });
    });
  }

  await db.withPlatform(async (tx) => {
    await queries.outbox.insertOutboxEvent(tx, {
      studioId: null,
      eventName: PLATFORM_FIXTURE.outboxEvent,
      payload: {},
    });
    await queries.audit.insertAuditEntry(tx, {
      studioId: null,
      actorType: 'system',
      actorId: 'fixture',
      door: 'system',
      action: PLATFORM_FIXTURE.auditAction,
      outcome: 'ok',
    });
    await queries.sandbox.insertSandboxMessage(tx, {
      studioId: null,
      template: 'fixture',
      toAddress: PLATFORM_FIXTURE.signInAddress,
      fromAddress: 'no-reply@fixture.example',
      subject: PLATFORM_FIXTURE.sandboxSubject,
      html: '<p>fixture</p>',
      text: 'fixture',
    });
    await queries.identity.insertSignInRequest(tx, {
      email: PLATFORM_FIXTURE.signInAddress,
      locale: 'en',
      redirectTo: null,
    });
  });
}
