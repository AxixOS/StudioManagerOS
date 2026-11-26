/**
 * The stand-in model: it answers every purpose with that purpose's own fixed
 * rules, calls nobody and costs nothing. Tests, the smoke suite and this
 * machine use it by default, so the whole path runs with real input and no
 * paid API is ever called from a test (CLAUDE.md, "Never").
 *
 * It counts tokens roughly, four characters to one, so that the ledger has
 * something to add up. The price of those tokens is zero.
 */
import type { Model } from '../model.ts';

export const STAND_IN = 'stand-in';

const roughly = (text: string): number => Math.ceil(text.length / 4);

export function standInModel(): Model {
  return {
    complete(request) {
      const output = request.standIn();
      return Promise.resolve({
        model: STAND_IN,
        stop: 'end' as const,
        output,
        tokens: {
          input: roughly((request.brief ?? '') + request.instructions + request.message),
          output: roughly(JSON.stringify(output)),
          cacheRead: 0,
          cacheWrite: 0,
        },
      });
    },

    converse(request) {
      const blocks = request.standIn();
      const content = JSON.stringify(blocks);
      return Promise.resolve({
        model: STAND_IN,
        stop: blocks.some((block) => block.type === 'tool_use') ? 'tool_use' : 'end',
        blocks,
        content,
        tokens: {
          input: roughly(
            request.instructions + JSON.stringify(request.tools) + JSON.stringify(request.turns),
          ),
          output: roughly(content),
          cacheRead: 0,
          cacheWrite: 0,
        },
      });
    },
  };
}
