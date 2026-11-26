import { describe, expect, it } from 'vitest';
import { CommandError, isCommandError } from './errors.ts';

describe('a command error', () => {
  it('is recognised, by its code too', () => {
    const error = new CommandError('conflict', 'stale_draft');
    expect(isCommandError(error)).toBe(true);
    expect(isCommandError(error, 'conflict')).toBe(true);
    expect(isCommandError(error, 'not_found')).toBe(false);
  });

  it('is recognised when another copy of this module made it', () => {
    // What the web framework does: pages and route handlers each load their own copy of a
    // module, and share one kernel. Such an error is no instance of this copy's class.
    const foreign = Object.assign(new Error('conflict: stale_draft'), {
      [Symbol.for('@studio/core/CommandError')]: true,
      code: 'conflict',
    });
    expect(foreign instanceof CommandError).toBe(false);
    expect(isCommandError(foreign, 'conflict')).toBe(true);
  });

  it('is not anything that merely looks like one', () => {
    const lookalike = Object.assign(new Error('conflict'), {
      name: 'CommandError',
      code: 'conflict',
    });
    expect(isCommandError(lookalike)).toBe(false);
    expect(isCommandError('conflict')).toBe(false);
    expect(isCommandError(null)).toBe(false);
  });
});
