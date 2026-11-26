/**
 * What each AI door may do, by name (ADRs 0056, 0057): the assistant and the
 * studio MCP server read and propose the same commands; a customer's
 * assistant at the public server reads what the site shows. Opening a command
 * to a door is a decision in its phase, and it is a change here.
 */
import { describe, expect, it } from 'vitest';
import { allCommands } from '../src/commands.ts';
import { decide, type Actor } from '../src/kernel/index.ts';
import { asAssistant, asMcpStudio } from '../src/testing/index.ts';

const STUDIO = '0193a000-0000-7000-8000-00000000000a';
const who = { userId: '0193a000-0000-7000-8000-0000000000a1', studioId: STUDIO };
const aiDoors: Actor[] = [
  asAssistant({ ...who, role: 'owner' }),
  asMcpStudio({ ...who, role: 'owner' }),
  { kind: 'mcp-public', door: 'mcp-public', studioId: STUDIO },
];

describe('the AI doors', () => {
  it('the assistant and the studio MCP server read 31 commands and propose 12, the same ones (ADRs 0056, 0057, 0059, 0060)', () => {
    const [assistant, mcpStudio] = aiDoors;
    if (assistant === undefined || mcpStudio === undefined) {
      throw new Error('The first AI doors are the assistant and the studio MCP server.');
    }
    const asAnOwner = (decision: 'run' | 'propose', door = assistant) =>
      allCommands
        .filter((command) => decide(command, door) === decision)
        .map((command) => command.name)
        .sort();
    expect(asAnOwner('run', mcpStudio)).toEqual(asAnOwner('run'));
    expect(asAnOwner('propose', mcpStudio)).toEqual(asAnOwner('propose'));
    expect(asAnOwner('run')).toEqual([
      'appointment.list',
      'booking-type.list',
      'booking.hours',
      'calendar.status',
      'client.duplicates',
      'client.get',
      'client.list',
      'company.get',
      'company.list',
      'coupon.list',
      'document.list',
      'document.view',
      'gallery.list',
      'gallery.view',
      'invoicing.settings',
      'lead-source.list',
      'lead.get',
      'lead.list',
      'page.get',
      'page.list',
      'payments.status',
      'print.orders',
      'print.shop-admin',
      'redirect.list',
      'report.overview',
      'service.list',
      'site.get',
      'studio.get',
      'task.list',
      'voucher-product.list',
      'voucher.list',
    ]);
    expect(asAnOwner('propose')).toEqual([
      'appointment.add',
      'client.add',
      'document.create',
      'document.issue',
      'document.send',
      'gallery.send',
      'lead.add',
      'lead.set-status',
      'page.publish',
      'payment.record',
      'task.add',
      'task.done',
    ]);
  });

  it('a customer’s assistant at the public MCP server reads what the site shows and asks for a time (ADR 0057)', () => {
    const publicDoor = aiDoors[2];
    if (publicDoor === undefined) throw new Error('The third AI door is the public MCP server.');
    const open = (decision: 'run' | 'propose') =>
      allCommands
        .filter((command) => decide(command, publicDoor) === decision)
        .map((command) => command.name)
        .sort();
    expect(open('run')).toEqual([
      'booking.ask',
      'booking.availability',
      'site.assistants',
      'voucher.order',
      'voucher.shop',
    ]);
    expect(open('propose')).toEqual([]);
  });
});
