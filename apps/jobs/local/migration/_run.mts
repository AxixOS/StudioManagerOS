import { localDatabaseUrl, localDev } from '@studio/config/env';
import { runSql } from '@studio/db/local';
const url = localDatabaseUrl(localDev.superuser);
console.log(
  JSON.stringify(
    await runSql(
      url,
      'select status, failure, survey from migration_runs order by created_at desc limit 1',
    ),
  ),
);
console.log(
  JSON.stringify(
    await runSql(
      url,
      "select source_table, count(*) filter (where target_id is not null) as imported, count(*) filter (where skipped is not null) as skipped, string_agg(distinct skipped, ',') as why from migration_records where run_id = (select id from migration_runs order by created_at desc limit 1) group by source_table",
    ),
  ),
);
