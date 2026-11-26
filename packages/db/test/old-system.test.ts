import { describe, expect, inject, it } from 'vitest';
import { createOldSystem, oldSystemRows } from '../src/local/index.ts';
import { connectOldSystem } from '../src/old-system.ts';

const posts = [{ slug: 'erster-beitrag', title: 'Erster Beitrag', words: 120 }];

describe('reading a copy of the old system', () => {
  it('counts and pages a table in the order of its ids, and only reads', async () => {
    const url = await createOldSystem(inject('postgres').superuserUrl, {
      database: 'old_system_test',
      posts,
    });
    const old = connectOldSystem(url);
    try {
      expect(await old.count('crm_clients')).toBe(oldSystemRows(posts).crm_clients?.length);
      expect(await old.count('not_a_table')).toBeNull();
      const first = await old.page('crm_clients', ['id', 'first_name', 'gone_column'], null, 3);
      expect(first).toHaveLength(3);
      expect(first[0]).toHaveProperty('gone_column', null);
      const rest = await old.page('crm_clients', ['id'], String(first[2]?.id), 100);
      expect(first.length + rest.length).toBe(8);
      // A name that is not a plain name never reaches the database.
      await expect(old.page('crm_clients; drop table x', ['id'], null, 1)).rejects.toThrow();
      expect((await old.page('blog_posts', ['content_html'], null, 1))[0]?.content_html).toContain(
        '<h2>',
      );
    } finally {
      await old.close();
    }
  });
});
