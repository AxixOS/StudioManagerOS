/**
 * Tasks and automations through the commands and against Postgres (ADR
 * 0059): a task is for a member and about a client of the studio; an
 * automation runs only for its own trigger, once, and adds its task through
 * the same command a person uses.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commands } from '../src/commands.ts';
import type { Kernel } from '../src/kernel/index.ts';
import { codeOf } from './helpers.ts';
import { jobs, run } from './media-helpers.ts';
import { createSiteHarness, type SiteHarness } from './site-helpers.ts';

let site: SiteHarness;
let kernel: Kernel;
const NOW = new Date('2026-11-24T10:00:00Z');

beforeAll(async () => {
  site = await createSiteHarness('tasks');
  kernel = site.kernelAt(NOW);
});

afterAll(async () => {
  await site.close();
});

describe('a task', () => {
  it('is added for a member, finished and opened again', async () => {
    const { id } = await run(
      kernel.run(
        commands.task.add,
        { title: 'Order the backdrop', dueOn: '2026-11-30', assigneeId: site.staff.userId },
        site.owner,
      ),
    );
    expect(
      await codeOf(
        kernel.run(
          commands.task.add,
          { title: 'For a stranger', assigneeId: '01890000-0000-7000-8000-0000000000ff' },
          site.owner,
        ),
      ),
    ).toBe('invalid_input:assignee');
    expect(
      await codeOf(
        kernel.run(
          commands.task.add,
          { title: 'Pretending', automationId: '01890000-0000-7000-8000-0000000000ff' },
          site.owner,
        ),
      ),
    ).toBe('forbidden:automation_only');
    const mine = await run(kernel.run(commands.task.list, { mine: true }, site.staff));
    expect(mine.tasks.map((task) => task.title)).toEqual(['Order the backdrop']);
    await run(kernel.run(commands.task.done, { id, done: true }, site.staff));
    expect((await run(kernel.run(commands.task.list, {}, site.staff))).tasks).toEqual([]);
    expect(
      (await run(kernel.run(commands.task.list, { done: true }, site.staff))).tasks,
    ).toHaveLength(1);
    await run(kernel.run(commands.task.done, { id, done: false }, site.staff));
    expect((await run(kernel.run(commands.task.list, {}, site.staff))).tasks).toHaveLength(1);
  });
});

describe('an automation', () => {
  it('runs only for its own trigger, once, and its task is added like a person’s', async () => {
    await run(
      kernel.run(
        commands.automation.save,
        {
          name: 'Call new enquiries',
          trigger: 'enquiry-received',
          action: { kind: 'add-task', title: 'Call back', dueInDays: 1, assigneeId: null },
        },
        site.owner,
      ),
    );
    expect(
      await codeOf(
        kernel.run(
          commands.automation.save,
          {
            name: 'By staff',
            trigger: 'enquiry-received',
            action: { kind: 'add-task', title: 'x', dueInDays: 1, assigneeId: null },
          },
          site.staff,
        ),
      ),
    ).toMatch(/^forbidden/);
    const lead = (await run(
      kernel.run(
        commands.lead.add,
        {
          name: 'Paul Gruber',
          email: 'paul.tasks@example.org',
          phone: null,
          companyName: null,
          leadSourceId: null,
          message: null,
        },
        site.owner,
      ),
    )) as { id: string };
    const booked = (await run(
      kernel.run(
        commands.appointment.add,
        {
          title: 'Portrait',
          startsAt: '2026-12-02T09:00:00.000Z',
          endsAt: '2026-12-02T10:00:00.000Z',
          location: null,
          notes: null,
          clientId: null,
        },
        site.owner,
      ),
    )) as { id: string };

    // A booking does not run the enquiry's rule: the old system ran every rule on every booking.
    const onBooking = await run(
      kernel.run(
        commands.automation.claim,
        { trigger: 'booking-confirmed', appointmentId: booked.id },
        jobs(site),
      ),
    );
    expect(onBooking.runs).toEqual([]);

    const claim = () =>
      run(
        kernel.run(
          commands.automation.claim,
          { trigger: 'enquiry-received', leadId: lead.id },
          jobs(site),
        ),
      );
    const [first] = (await claim()).runs;
    expect(first).toMatchObject({
      taskId: null,
      task: { title: 'Call back', dueOn: '2026-11-25' },
    });
    // What the jobs app does: the same command a person uses, then keep which task it was.
    const { id: taskId } = await run(
      kernel.run(
        commands.task.add,
        {
          ...first?.task,
          title: first?.task.title ?? '',
          automationId: first?.automationId ?? null,
        },
        jobs(site),
      ),
    );
    await run(
      kernel.run(commands.automation.keepTask, { runId: first?.runId ?? '', taskId }, jobs(site)),
    );
    const again = (await claim()).runs;
    expect(again).toHaveLength(1);
    expect(again[0]?.taskId).toBe(taskId);
    const listed = await run(kernel.run(commands.task.list, {}, site.owner));
    expect(listed.tasks.find((task) => task.id === taskId)?.automatic).toBe(true);
  });
});
