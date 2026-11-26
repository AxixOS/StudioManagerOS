/**
 * One attempt per tenant table to write a row that names another studio, from
 * inside a studio context. Every attempt must be refused by row-level security.
 * A tenant table added later fails the isolation test until it has one here.
 */
import { schema, type Database } from '../src/index.ts';
import { demoPeople } from '../src/local/index.ts';
import { contractPlantings } from './planting-attempts-contracts.ts';
import { messagePlantings } from './planting-attempts-messages.ts';
import { migrationPlantings } from './planting-attempts-migration.ts';
import { writingPlantings } from './planting-attempts-writing.ts';
import { galleryPlantings } from './planting-attempts-galleries.ts';
import { assistantPlantings } from './planting-attempts-assistant.ts';
import { mcpPlantings } from './planting-attempts-mcp.ts';
import { printPlantings } from './planting-attempts-prints.ts';
import { paymentPlantings } from './planting-attempts-payments.ts';

/** A document id nobody has: row security refuses before any foreign key is looked at. */
const PLANTED_DOCUMENT = '01890000-0000-7000-8000-000000000000';

export const plantingAttempts = (
  db: Database,
  A: string,
  B: string,
): Record<string, () => Promise<unknown>> => ({
  domains: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.domains).values({ studioId: B, host: 'planted.localhost', kind: 'custom' }),
    ),
  audit_log: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.auditLog).values({
        studioId: B,
        actorType: 'user',
        door: 'ui',
        action: 'planted',
        outcome: 'ok',
      }),
    ),
  outbox: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.outbox).values({ studioId: B, eventName: 'planted', payload: {} }),
    ),
  members: () =>
    db.withStudio(A, (tx) =>
      tx
        .insert(schema.members)
        .values({ studioId: B, userId: demoPeople.ownerA.id, role: 'owner' }),
    ),
  invitations: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.invitations).values({
        studioId: B,
        email: 'planted@atelier-nord.example',
        role: 'owner',
        invitedBy: demoPeople.ownerA.id,
        expiresAt: new Date(Date.now() + 60_000),
      }),
    ),
  proposals: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.proposals).values({
        studioId: B,
        command: 'planted.command',
        input: {},
        inputHash: 'planted',
        preview: {},
        requestedByType: 'user',
        requestedById: demoPeople.ownerA.id,
        door: 'ui',
        expiresAt: new Date(Date.now() + 60_000),
      }),
    ),
  site_settings: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.siteSettings).values({ studioId: B, layout: 'classic', palette: 'planted' }),
    ),
  pages: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.pages).values({
        studioId: B,
        groupId: '0193c000-0000-7000-8000-0000000000c1',
        locale: 'en',
        path: '/planted',
      }),
    ),
  page_versions: () =>
    db.withStudio(A, async (tx) => {
      // Even pointing at one of A's own pages, the row may not carry B's id.
      const own = await tx.select({ id: schema.pages.id }).from(schema.pages);
      await tx.insert(schema.pageVersions).values({
        studioId: B,
        pageId: own[0]?.id ?? A,
        version: 99,
        schemaVersion: 1,
        title: 'planted',
        blocks: [],
        createdByType: 'user',
        createdById: demoPeople.ownerA.id,
      });
    }),
  redirects: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.redirects).values({
        studioId: B,
        fromPath: '/planted',
        toPath: '/',
        reason: 'added',
        createdByType: 'user',
        createdById: demoPeople.ownerA.id,
      }),
    ),
  page_schedules: () =>
    db.withStudio(A, async (tx) => {
      const own = await tx
        .select({ pageId: schema.pageVersions.pageId, id: schema.pageVersions.id })
        .from(schema.pageVersions);
      await tx.insert(schema.pageSchedules).values({
        studioId: B,
        pageId: own[0]?.pageId ?? A,
        versionId: own[0]?.id ?? A,
        publishAt: new Date(),
        createdByType: 'user',
        createdById: demoPeople.ownerA.id,
      });
    }),
  page_drafts: () =>
    db.withStudio(A, async (tx) => {
      const own = await tx.select({ id: schema.pages.id }).from(schema.pages);
      await tx.insert(schema.pageDrafts).values({
        studioId: B,
        pageId: own[0]?.id ?? A,
        revision: 1,
        document: { title: 'planted' },
        updatedByType: 'user',
        updatedById: demoPeople.ownerA.id,
      });
    }),
  assets: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.assets).values({
        studioId: B,
        publicId: 'a'.repeat(32),
        status: 'uploading',
        fileName: 'planted.jpg',
        contentType: 'image/jpeg',
        byteSize: 1,
        originalKey: 'studios/planted/assets/planted/original',
        createdByType: 'user',
        createdById: demoPeople.ownerA.id,
      }),
    ),
  ai_usage: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.aiUsage).values({
        studioId: B,
        purpose: 'planted.purpose',
        payer: 'platform',
        model: 'fake',
        inputTokens: 1,
        outputTokens: 1,
        costMicroUsd: 0,
        latencyMs: 1,
        outcome: 'ok',
      }),
    ),
  onboarding_runs: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.onboardingRuns).values({
        studioId: B,
        sourceUrl: 'https://planted.example/',
        createdByType: 'user',
        createdById: demoPeople.ownerA.id,
      }),
    ),
  // These two point at a run of studio B. Whatever run is named, the row itself is refused first.
  onboarding_events: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.onboardingEvents).values({
        studioId: B,
        runId: '0193b000-0000-7000-8000-0000000000e1',
        seq: 1,
        code: 'planted',
      }),
    ),
  onboarding_pages: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.onboardingPages).values({
        studioId: B,
        runId: '0193b000-0000-7000-8000-0000000000e1',
        url: 'https://planted.example/',
        title: 'planted',
        text: 'planted',
      }),
    ),
  services: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.services).values({
        studioId: B,
        name: 'planted',
        position: 1,
        createdByType: 'user',
        createdById: demoPeople.ownerA.id,
      }),
    ),
  lead_sources: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.leadSources).values({ studioId: B, name: 'planted', position: 1 }),
    ),
  companies: () =>
    db.withStudio(A, (tx) => tx.insert(schema.companies).values({ studioId: B, name: 'planted' })),
  clients: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.clients).values({
        studioId: B,
        firstName: 'planted',
        createdByType: 'user',
        createdById: demoPeople.ownerA.id,
      }),
    ),
  client_imports: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.clientImports).values({
        studioId: B,
        counts: {},
        importedByType: 'user',
        importedById: demoPeople.ownerA.id,
      }),
    ),
  // Points at clients of studio B. Whatever clients are named, the row itself is refused first.
  client_merges: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.clientMerges).values({
        studioId: B,
        survivorId: '0193b000-0000-7000-8000-0000000000f1',
        mergedId: '0193b000-0000-7000-8000-0000000000f2',
        survivorBefore: {},
        moved: {},
        mergedByType: 'user',
        mergedById: demoPeople.ownerA.id,
      }),
    ),
  leads: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.leads).values({
        studioId: B,
        form: 'contact',
        name: 'planted',
        email: 'planted@atelier-nord.example',
        emailKey: 'planted@atelier-nord.example',
        createdByType: 'visitor',
        createdById: 'anonymous',
      }),
    ),
  lead_blocks: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.leadBlocks).values({ studioId: B, kind: 'word', value: 'planted' }),
    ),
  form_sends: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.formSends).values({ studioId: B, sender: 'planted' }),
    ),
  booking_types: () =>
    db.withStudio(A, (tx) =>
      tx
        .insert(schema.bookingTypes)
        .values({ studioId: B, name: 'planted', durationMinutes: 60, position: 1 }),
    ),
  opening_hours: () =>
    db.withStudio(A, (tx) =>
      tx
        .insert(schema.openingHours)
        .values({ studioId: B, weekday: 1, startMinute: 540, endMinute: 1020 }),
    ),
  blocked_times: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.blockedTimes).values({
        studioId: B,
        startsAt: new Date('2026-12-24T00:00:00Z'),
        endsAt: new Date('2026-12-27T00:00:00Z'),
      }),
    ),
  appointments: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.appointments).values({
        studioId: B,
        title: 'planted',
        startsAt: new Date('2026-12-01T09:00:00Z'),
        endsAt: new Date('2026-12-01T10:00:00Z'),
        source: 'manual',
        createdByType: 'user',
        createdById: demoPeople.ownerA.id,
      }),
    ),
  calendar_connections: () =>
    db.withStudio(A, (tx) =>
      tx
        .insert(schema.calendarConnections)
        .values({ studioId: B, redirectUri: 'http://planted.example/', connectedBy: 'planted' }),
    ),
  calendar_busy: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.calendarBusy).values({
        studioId: B,
        startsAt: new Date('2026-12-01T09:00:00Z'),
        endsAt: new Date('2026-12-01T10:00:00Z'),
      }),
    ),
  invoice_settings: () =>
    db.withStudio(A, (tx) => tx.insert(schema.invoiceSettings).values({ studioId: B })),
  documents: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.documents).values({
        studioId: B,
        kind: 'invoice',
        locale: 'de',
        currency: 'EUR',
        taxMode: 'standard',
        pricesIncludeTax: true,
      }),
    ),
  document_lines: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.documentLines).values({
        studioId: B,
        documentId: PLANTED_DOCUMENT,
        position: 1,
        description: 'planted',
        unitPriceMinor: 100,
        rateBp: 2000,
      }),
    ),
  document_counters: () =>
    db.withStudio(A, (tx) =>
      tx
        .insert(schema.documentCounters)
        .values({ studioId: B, kind: 'invoice', year: 2026, last: 1 }),
    ),
  document_files: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.documentFiles).values({
        studioId: B,
        documentId: PLANTED_DOCUMENT,
        storageKey: 'planted.pdf',
        sha256: '0'.repeat(64),
        sizeBytes: 1,
      }),
    ),
  payments: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.payments).values({
        studioId: B,
        documentId: PLANTED_DOCUMENT,
        amountMinor: 100,
        currency: 'EUR',
        source: 'manual',
        method: 'planted',
        receivedOn: '2026-11-19',
        recordedBy: 'planted',
      }),
    ),
  document_reminders: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.documentReminders).values({
        studioId: B,
        documentId: PLANTED_DOCUMENT,
        stage: 0,
        balanceMinor: 100,
      }),
    ),
  sandbox_messages: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.sandboxMessages).values({
        studioId: B,
        template: 'planted',
        toAddress: 'planted@atelier-nord.example',
        fromAddress: 'planted@atelier-nord.example',
        subject: 'planted',
        html: '',
        text: '',
      }),
    ),
  ...paymentPlantings(db, A, B),
  ...galleryPlantings(db, A, B),
  ...printPlantings(db, A, B),
  ...assistantPlantings(db, A, B),
  ...mcpPlantings(db, A, B),
  ...contractPlantings(db, A, B),
  ...messagePlantings(db, A, B),
  ...writingPlantings(db, A, B),
  ...migrationPlantings(db, A, B),
});
