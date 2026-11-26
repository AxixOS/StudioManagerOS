import journal from '../migrations/meta/_journal.json' with { type: 'json' };

/** How many migrations this build of the code expects the database to have applied. */
export const expectedMigrations: number = journal.entries.length;
