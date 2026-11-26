# @studio/ai

The only code in this repository that calls a model (ADR 0015, ADR 0036). Everything else asks it to, by naming a purpose.

## One way in

```ts
const answer = await ai.run('onboarding.extract-services', {
  studioId,
  payer: 'platform', // or 'studio'; a purpose says which it accepts
  input: { pages },
});
// { status: 'ok', output } | 'refused' | 'invalid' | 'max_tokens' | 'over_budget'
```

- **Before a platform-paid call** the studio's budget is asked. With nothing left, no model is called and the answer is `over_budget`.
- **After every call**, whatever became of it, the ledger is told what it used and what it cost at list price. The jobs app provides the ledger through the command layer (`ai.record-usage`), so a studio's usage is a sum of rows in `ai_usage`.
- **The answer is held against the purpose's schema.** One that does not fit is asked for once more and then reported as `invalid`, never patched up.
- **A status is an answer.** The model declining, being cut off or not keeping to the shape comes back as a status. Only a failure of ours or the provider's throws, so that the job around the call tries again.

## What a model says is never believed here

`run()` returns what the model answered. Whether any of it reaches a page is decided by plain code in `@studio/core/onboarding`: `confirm` holds what was read against the studio's own pages, `checkCopy` holds what was written against the confirmed facts. The shared brief (`src/brief.ts`) asks the model to keep to the input; it does not make anything true.

## A purpose

A purpose is a folder in `src/purposes/<name>/`:

```
prompt.v2.ts    the instructions, in a numbered version
stand-in.ts     what the stand-in answers: fixed rules, no model
index.ts        definePurpose({ name, payers, model, effort, maxOutputTokens,
                promptVersion, input, output, message, standIn, … })
```

The schemas of what goes in and what must come out live with the rules that check them, in `packages/core/src/<feature>/domain/`.

## Adding a purpose

1. Write the input and output schemas, and the guard that will check the answer, in `packages/core/src/<feature>/domain/`, with unit tests. Decide there what happens when the guard says no.
2. Create the folder: `prompt.v1.ts`, `stand-in.ts`, `index.ts`. Set `personalData: false` unless Matt has approved otherwise; then name the approval (`{ approvedBy: 'Matt', on, decision }`). A purpose that needs to see pictures returns them from `pictures(input)`: they go in front of the message.
3. List it in `src/purposes/index.ts`.
4. Add golden cases to `src/evals/cases.ts` and a grader to `src/evals/harness.ts`. A grader uses the product's own guard, so the eval and the product cannot disagree.
5. Run `pnpm --filter @studio/ai evals <name>`.

**Changing a prompt** is a new file (`prompt.v3.ts`), a new `promptVersion`, and a run of that purpose's evals. Changing the brief changes every purpose: run them all.

## The stand-in

On this machine, in tests and in the smoke suite, `AI_MODEL` is `stand-in`. For each purpose it answers by a handful of fixed rules from the same input a model would get. It costs nothing and calls nobody, and its answers go through the same guards as a model's, so the path under test is the real one. It is only as good as its rules, and production refuses to start with it.

## The real model

`src/models/anthropic.ts` is the only file that imports the SDK (lint). It is used when `AI_MODEL=anthropic` and `ANTHROPIC_API_KEY` are in the environment; on this machine they come from a root `.env.local` that Git ignores and nobody opens on camera.

```
pnpm --filter @studio/ai evals            # every purpose, against whichever model the environment names
pnpm --filter @studio/ai evals <purpose>  # one purpose
```

Against the stand-in an eval run is free and proves the graders. Against the real model it costs money, and the total at list price is printed at the end. It is never part of `pnpm verify` or the smoke suite.
