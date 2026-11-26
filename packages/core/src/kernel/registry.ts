import type { Command } from './command.ts';

/** Every command the application has, by name. Built once at start-up. */
export interface Registry {
  get(name: string): Command | undefined;
  all(): readonly Command[];
}

export function createRegistry(commands: readonly Command[]): Registry {
  const byName = new Map<string, Command>();
  for (const command of commands) {
    if (byName.has(command.name)) {
      throw new Error(`Two commands are named "${command.name}".`);
    }
    byName.set(command.name, command);
  }
  const all = Object.freeze([...byName.values()]);
  return {
    get: (name) => byName.get(name),
    all: () => all,
  };
}
