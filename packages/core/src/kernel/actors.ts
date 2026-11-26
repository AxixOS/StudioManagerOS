/**
 * Who is acting, and through which front door (ADR 0020).
 *
 * Every actor names the studio it acts in. A front door builds the actor from
 * something it has verified (a session, a token, a signed webhook) and never
 * from anything the caller merely claims.
 */
import { roleCan, systemCan, type MemberRole, type Permission } from '../auth/permissions.ts';

export const DOORS = [
  'ui',
  'assistant',
  'mcp-studio',
  'mcp-public',
  'site',
  'portal',
  'system',
] as const;
export type Door = (typeof DOORS)[number];

interface Person {
  userId: string;
  /** Their role in the studio they act in, or `null` if they are not a member of it. */
  role: MemberRole | null;
}

/** A signed-in person using the admin. The only actor that can approve a proposal. */
export interface UserActor extends Person {
  kind: 'user';
  door: 'ui';
  email: string;
  /** `null` only while creating their first studio. */
  studioId: string | null;
}

/** The in-app assistant, acting on behalf of a signed-in person and never with more rights (Phase 14). */
export interface AssistantActor extends Person {
  kind: 'assistant';
  door: 'assistant';
  studioId: string;
}

/** A staff member's own AI client, through the studio MCP server (Phase 15). */
export interface McpStudioActor extends Person {
  kind: 'mcp-studio';
  door: 'mcp-studio';
  studioId: string;
  tokenId: string;
}

/** An anonymous visitor's AI client, through a studio's public MCP server (Phase 15). */
export interface McpPublicActor {
  kind: 'mcp-public';
  door: 'mcp-public';
  studioId: string;
  /**
   * Who sent the request, as the same daily keyed hash of its network address
   * a site visitor has (ADR 0045, ADR 0057). Absent when the route could not tell.
   */
  sender?: string;
}

/**
 * Somebody looking at a studio's public site. Nobody is signed in: the studio
 * comes from the host name of the request and from nothing the visitor sends.
 */
export interface SiteVisitorActor {
  kind: 'visitor';
  door: 'site';
  studioId: string;
  /**
   * Who sent the request, as a keyed hash of its network address that changes
   * every day (ADR 0045). Made by the site's route; the address itself never
   * reaches a command. Absent when the route could not tell.
   */
  sender?: string;
}

/**
 * A client or a guest signed in to the studio's portal (ADR 0053). The site's
 * route builds it from a live portal session found by the cookie's hash, never
 * from anything the request names. A command opens itself to it with
 * `exposure: { portal: true }` and learns whose it is from here, never from its input.
 */
export interface PortalActor {
  kind: 'client';
  door: 'portal';
  studioId: string;
  /** The portal viewer: one address at this studio. */
  viewerId: string;
  /** The studio's client with that address; `null` for a guest. */
  clientId: string | null;
}

/** A job or a webhook. `source` says which one, e.g. `jobs` or `stripe`. */
export interface SystemActor {
  kind: 'system';
  door: 'system';
  source: string;
  studioId: string;
}

export type Actor =
  | UserActor
  | AssistantActor
  | McpStudioActor
  | McpPublicActor
  | SiteVisitorActor
  | PortalActor
  | SystemActor;

/** How the actor is written in the audit log and on a proposal. */
export function actorId(actor: Actor): string {
  switch (actor.kind) {
    case 'user':
    case 'assistant':
      return actor.userId;
    case 'mcp-studio':
      return `${actor.userId}:${actor.tokenId}`;
    case 'mcp-public':
    case 'visitor':
      return 'anonymous';
    case 'client':
      return actor.viewerId;
    case 'system':
      return actor.source;
  }
}

export function actorHolds(actor: Actor, permission: Permission): boolean {
  switch (actor.kind) {
    case 'user':
    case 'assistant':
    case 'mcp-studio':
      return roleCan(actor.role, permission);
    case 'system':
      return systemCan(actor.source, permission);
    case 'mcp-public':
    case 'visitor':
    case 'client':
      // A public door and the portal are opened per command, never by a permission.
      return false;
  }
}
