// `pnpm --filter @studio/ai evals [purpose]`: runs the evals and prints the scores.
//
// Against the stand-in by default, which costs nothing and proves the graders.
// With AI_MODEL=anthropic and a key in the environment it calls the real
// model: that costs money, and the total is printed at the end. It is never
// part of `pnpm verify` or the smoke suite. A run stops calling the model once
// it has spent EVALS_MAX_MICRO_USD (two US dollars unless set), and the cases
// it could not ask count for nothing, so a capped run fails (ADR 0061).
import { getEnv } from '@studio/config/env';
import { anthropicModel } from '../models/anthropic.ts';
import { standInModel } from '../models/stand-in.ts';
import { CHAT_PURPOSES, PURPOSE_NAMES } from '../purposes/index.ts';
import { createAi } from '../run.ts';
import { runEvals, THRESHOLD } from './harness.ts';

const env = getEnv();
const wanted = process.argv[2];
const KNOWN: string[] = [...PURPOSE_NAMES, ...Object.keys(CHAT_PURPOSES)];
if (wanted !== undefined && !KNOWN.includes(wanted)) {
  console.error(`Unknown purpose "${wanted}". Known: ${KNOWN.join(', ')}`);
  process.exit(2);
}

/** The most one run may spend. */
const capMicroUsd = env.EVALS_MAX_MICRO_USD ?? 2_000_000;
let spentMicroUsd = 0;
let calls = 0;
const ai = createAi({
  model:
    env.AI_MODEL === 'anthropic' && env.ANTHROPIC_API_KEY !== undefined
      ? anthropicModel({
          apiKey: env.ANTHROPIC_API_KEY,
          ...(env.AI_INFERENCE_GEO === undefined ? {} : { inferenceGeo: env.AI_INFERENCE_GEO }),
        })
      : standInModel(),
  // No studio pays for an eval: the cost is added up here and printed.
  ledger: {
    budgetLeft: () => Promise.resolve(spentMicroUsd < capMicroUsd),
    record: (_studioId, usage) => {
      spentMicroUsd += usage.costMicroUsd;
      calls += 1;
      return Promise.resolve();
    },
  },
});

console.log(`Model: ${env.AI_MODEL}`);
if (env.AI_MODEL !== 'anthropic') {
  console.log(
    'Against the stand-in: this proves the graders, not the prompts. The real run is still owed.',
  );
}
const report = await runEvals(ai, wanted as Parameters<typeof runEvals>[1]);
for (const result of report.results) {
  console.log(
    `\n${result.purpose} · ${result.case}: ${result.score.toFixed(2)} (${result.status})`,
  );
  for (const entry of result.checks) {
    const mark = entry.pass ? 'pass' : entry.hard ? 'FAIL' : 'part';
    console.log(`  ${mark}  ${entry.name}${entry.note === '' ? '' : `: ${entry.note}`}`);
  }
}
console.log('');
for (const [purpose, score] of Object.entries(report.scores)) {
  console.log(`${purpose}: ${score.toFixed(2)} (needs ${THRESHOLD.toFixed(2)})`);
}
console.log(
  `${String(calls)} calls, ${(spentMicroUsd / 1_000_000).toFixed(4)} US dollars at list price.`,
);
if (spentMicroUsd >= capMicroUsd) {
  console.log(`Stopped at the cap of ${(capMicroUsd / 1_000_000).toFixed(2)} US dollars.`);
}
process.exit(report.passed ? 0 : 1);
