import { describe, expect, it } from 'vitest';
import { daysBetween, dueDateOf, paymentState, reminderDue } from './ledger.ts';

const invoice = {
  grossMinor: 18_000,
  creditedMinor: 0,
  paidMinor: 0,
  dueDate: '2026-12-08',
  today: '2026-11-24',
};

describe('what is still owed', () => {
  it('is the total, less credit notes, less payments', () => {
    expect(paymentState(invoice)).toEqual({
      balanceMinor: 18_000,
      status: 'unpaid',
      overdue: false,
    });
    expect(paymentState({ ...invoice, paidMinor: 5_000 })).toEqual({
      balanceMinor: 13_000,
      status: 'partially_paid',
      overdue: false,
    });
    expect(paymentState({ ...invoice, creditedMinor: 3_000, paidMinor: 15_000 }).status).toBe(
      'paid',
    );
    expect(paymentState({ ...invoice, creditedMinor: 18_000 }).status).toBe('credited');
  });

  it('is overdue after the due date, and that never hides a part-payment', () => {
    const late = { ...invoice, today: '2026-12-09' };
    expect(paymentState({ ...invoice, today: '2026-12-08' }).overdue).toBe(false);
    expect(paymentState(late).overdue).toBe(true);
    expect(paymentState({ ...late, paidMinor: 1 })).toEqual({
      balanceMinor: 17_999,
      status: 'partially_paid',
      overdue: true,
    });
    expect(paymentState({ ...late, paidMinor: 18_000 }).overdue).toBe(false);
  });

  it('is never negative when more was paid than owed', () => {
    expect(paymentState({ ...invoice, paidMinor: 20_000 })).toEqual({
      balanceMinor: 0,
      status: 'paid',
      overdue: false,
    });
  });
});

describe('payment reminders', () => {
  const due = { balanceMinor: 18_000, dueDate: '2026-12-08', sentStages: [] as number[] };

  it('come three days before, on the day, and a week and two after, then stop', () => {
    expect(reminderDue({ ...due, today: '2026-12-04' })).toBeNull();
    expect(reminderDue({ ...due, today: '2026-12-05' })).toBe(-3);
    expect(reminderDue({ ...due, today: '2026-12-08', sentStages: [-3] })).toBe(0);
    expect(reminderDue({ ...due, today: '2026-12-15', sentStages: [-3, 0] })).toBe(7);
    expect(reminderDue({ ...due, today: '2026-12-22', sentStages: [-3, 0, 7] })).toBe(14);
    expect(reminderDue({ ...due, today: '2027-02-01', sentStages: [-3, 0, 7, 14] })).toBeNull();
  });

  it('send each stage once, and after a pause only the latest', () => {
    expect(reminderDue({ ...due, today: '2026-12-05', sentStages: [-3] })).toBeNull();
    // Nothing went out for three weeks: only the fourteen-day reminder, not four at once.
    expect(reminderDue({ ...due, today: '2026-12-29' })).toBe(14);
    expect(reminderDue({ ...due, today: '2026-12-10', sentStages: [7] })).toBeNull();
  });

  it('say nothing once nothing is owed', () => {
    expect(reminderDue({ ...due, balanceMinor: 0, today: '2026-12-15' })).toBeNull();
  });
});

describe('dates', () => {
  it('count whole days, across a month and a clock change', () => {
    expect(daysBetween('2026-11-24', '2026-12-08')).toBe(14);
    expect(daysBetween('2026-12-08', '2026-11-24')).toBe(-14);
    expect(daysBetween('2026-03-28', '2026-03-30')).toBe(2);
    expect(dueDateOf('2026-11-24', 14)).toBe('2026-12-08');
    expect(dueDateOf('2026-12-24', 14)).toBe('2027-01-07');
    expect(dueDateOf('2026-11-24', 0)).toBe('2026-11-24');
  });
});
