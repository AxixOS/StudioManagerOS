/**
 * Helpers for tests of code that runs commands. Not used by the application.
 */
import type { EventSink, JobEvent } from '../events.ts';
import type { MemberRole } from '../auth/permissions.ts';
import type {
  AssistantActor,
  McpStudioActor,
  PortalActor,
  SiteVisitorActor,
  SystemActor,
  UserActor,
} from '../kernel/index.ts';

export { sampleBlocks, samplePage } from './sample-blocks.ts';

/** A job system that only remembers what it was given. */
export interface RecordingSink extends EventSink {
  readonly events: JobEvent[];
  /** Makes the next sends fail, as when the job system is unreachable. */
  failing: boolean;
}

export function recordingSink(): RecordingSink {
  const events: JobEvent[] = [];
  const sink: RecordingSink = {
    events,
    failing: false,
    send(batch) {
      if (sink.failing) return Promise.reject(new Error('the job system is unreachable'));
      events.push(...batch);
      return Promise.resolve();
    },
  };
  return sink;
}

interface Who {
  userId: string;
  email?: string;
  studioId: string | null;
  role: MemberRole | null;
}

export const asUser = (who: Who): UserActor => ({
  kind: 'user',
  door: 'ui',
  userId: who.userId,
  email: who.email ?? 'someone@test.example',
  studioId: who.studioId,
  role: who.role,
});

export const asAssistant = (who: Who & { studioId: string }): AssistantActor => ({
  kind: 'assistant',
  door: 'assistant',
  userId: who.userId,
  studioId: who.studioId,
  role: who.role,
});

export const asMcpStudio = (who: Who & { studioId: string }): McpStudioActor => ({
  kind: 'mcp-studio',
  door: 'mcp-studio',
  userId: who.userId,
  studioId: who.studioId,
  role: who.role,
  tokenId: 'test-token',
});

/** Somebody looking at the public site of `studioId`. */
export const asVisitor = (studioId: string): SiteVisitorActor => ({
  kind: 'visitor',
  door: 'site',
  studioId,
});

/** A client (or, without a client, a guest) signed in to the portal of `studioId` (ADR 0053). */
export const asClient = (
  studioId: string,
  viewerId: string,
  clientId: string | null,
): PortalActor => ({
  kind: 'client',
  door: 'portal',
  studioId,
  viewerId,
  clientId,
});

export const asSystem = (source: string, studioId: string): SystemActor => ({
  kind: 'system',
  door: 'system',
  source,
  studioId,
});
