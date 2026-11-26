import { getEnv } from '@studio/config/env';

/**
 * Runs once when a server instance starts, before it takes requests.
 * `getEnv()` throws if the environment is incomplete or unsafe (ADR 0007),
 * so a deployment that could contact a real customer never comes up.
 */
export function register(): void {
  getEnv();
}
