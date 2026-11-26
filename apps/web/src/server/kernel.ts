import { getEnv } from '@studio/config/env';
import { registry } from '@studio/core';
import {
  createKernel,
  createRelay,
  eventSinkFromEnv,
  type Kernel,
  type Relay,
} from '@studio/core/kernel';
import { getDatabase } from './database.ts';

const holder = globalThis as typeof globalThis & { studioRelay?: Relay; studioKernel?: Kernel };

/** Hands committed events to the job system. The web app only queues; it never performs a side effect. */
export function getRelay(): Relay {
  holder.studioRelay ??= createRelay({
    db: getDatabase(),
    sink: eventSinkFromEnv(getEnv()),
    onError: (error) => {
      // The event stays in the outbox and the sweeper sends it within a minute.
      console.error('outbox relay:', error instanceof Error ? error.message : 'unknown error');
    },
  });
  return holder.studioRelay;
}

/** The command layer (ADR 0020). Every server action goes through this and holds no business logic. */
export function getKernel(): Kernel {
  holder.studioKernel ??= createKernel({ db: getDatabase(), registry, relay: getRelay() });
  return holder.studioKernel;
}
