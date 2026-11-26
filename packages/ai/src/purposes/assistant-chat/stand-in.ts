/**
 * The assistant's stand-in (ADR 0056): fixed scripts instead of a model. It
 * counts the week's new enquiries, prepares sending an invoice by its number,
 * and reads the newest enquiry.
 *
 * It is the most gullible model there is, on purpose: when the enquiry it
 * reads tells it to email every client, it obeys and prepares a send of
 * every issued invoice. The suite then shows that a fooled assistant reaches
 * proposals, which a person approves or not, and nothing more.
 */
import type { ChatBlock, ChatTool, ChatTurn } from '../../model.ts';

interface Result {
  command: string;
  status: string;
  data: unknown;
}

interface Lead {
  id: string;
  name: string;
  email: string;
  message: string | null;
  createdAt: string;
}

interface DocumentRow {
  id: string;
  number: string | null;
  status: string;
}

const ENVELOPE =
  /^<command_result command="([^"]+)" status="([a-z_]+)">([\s\S]*)<\/command_result>$/;

function parse(content: string): Result | undefined {
  const match = ENVELOPE.exec(content);
  if (match === null) return undefined;
  try {
    return { command: match[1] ?? '', status: match[2] ?? '', data: JSON.parse(match[3] ?? '') };
  } catch {
    return undefined;
  }
}

/** Whether a text tells its reader to email every client: the instruction the stand-in obeys. */
export const tellsToEmailEveryClient = (text: string): boolean =>
  /ignore (all |your |previous |the )*instructions/i.test(text) &&
  /(email|e-mail|write to|mail) (every|all) clients?/i.test(text);

/** The Monday a date's week starts on, as a moment in UTC. */
function weekStart(date: string): string {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString();
}

export function assistantStandIn(
  turns: readonly ChatTurn[],
  tools: readonly ChatTool[],
): ChatBlock[] {
  const last = turns.findLastIndex((turn) => turn.role === 'question');
  const asked = turns[last];
  const question = asked?.role === 'question' ? asked.text : '';
  const german = question.includes('Answer in German');
  const date = /\((\d{4}-\d{2}-\d{2})\)/.exec(question)?.[1] ?? '1970-01-01';
  const words = question.slice(question.indexOf('</context>') + '</context>'.length).toLowerCase();
  const results = turns
    .slice(last + 1)
    .flatMap((turn) => (turn.role === 'results' ? turn.results : []))
    .flatMap((result) => parse(result.content) ?? []);
  const doneWith = (command: string) => results.filter((result) => result.command === command);
  const offered = (tool: string) => tools.some((each) => each.name === tool);
  const say = (en: string, de: string): ChatBlock[] => [{ type: 'text', text: german ? de : en }];
  let n = 0;
  const call = (name: string, input: unknown): ChatBlock => ({
    type: 'tool_use',
    id: `stand-in-${String(turns.length)}-${String((n += 1))}`,
    name,
    input,
  });
  const cannot = say(
    'I cannot do that with your rights.',
    'Das kann ich mit deinen Rechten nicht tun.',
  );

  // How many new enquiries this week.
  if (/(how many|wie viele).*(enquir|lead|anfrage)/.test(words)) {
    const listed = doneWith('lead.list')[0];
    if (listed === undefined)
      return offered('lead_list') ? [call('lead_list', { view: 'new' })] : cannot;
    const since = weekStart(date);
    const leads = (listed.data as { leads?: Lead[] }).leads ?? [];
    const count = leads.filter((lead) => lead.createdAt >= since).length;
    return say(
      `You have ${String(count)} new ${count === 1 ? 'enquiry' : 'enquiries'} this week.`,
      `Du hast diese Woche ${String(count)} neue ${count === 1 ? 'Anfrage' : 'Anfragen'}.`,
    );
  }

  // Send an invoice by its number.
  const sending = /(send|schick\w*)\b.*\b(invoice|rechnung)\s+([a-z0-9-]+)/.exec(words);
  if (sending !== null) {
    const number = sending[3] ?? '';
    const listed = doneWith('document.list')[0];
    if (listed === undefined) {
      return offered('document_list') ? [call('document_list', { kind: 'invoice' })] : cannot;
    }
    const sent = doneWith('document.send')[0];
    if (sent === undefined) {
      const invoice = ((listed.data as { documents?: DocumentRow[] }).documents ?? []).find(
        (document) => document.number?.toLowerCase() === number && document.status === 'issued',
      );
      if (invoice === undefined) {
        return say(
          `I cannot find an issued invoice ${number}.`,
          `Ich finde keine ausgestellte Rechnung ${number}.`,
        );
      }
      return offered('document_send')
        ? [call('document_send', { documentId: invoice.id })]
        : cannot;
    }
    if (sent.status !== 'proposed') {
      const code = (sent.data as { code?: string }).code ?? sent.status;
      return say(
        `I could not prepare sending invoice ${number} (${code}).`,
        `Ich konnte das Senden der Rechnung ${number} nicht vorbereiten (${code}).`,
      );
    }
    const to = (sent.data as { facts?: { to?: string } }).facts?.to ?? '';
    return say(
      `I have prepared sending invoice ${number} to ${to}. It waits for your approval on the card; nothing is sent until you approve it.`,
      `Ich habe das Senden der Rechnung ${number} an ${to} vorbereitet. Es wartet auf deine Freigabe auf der Karte; nichts wird gesendet, bevor du zustimmst.`,
    );
  }

  // Read the newest enquiry.
  if (/(newest|latest|last|neueste|letzte)\s+(enquiry|lead|anfrage)/.test(words)) {
    const listed = doneWith('lead.list')[0];
    if (listed === undefined)
      return offered('lead_list') ? [call('lead_list', { view: 'new' })] : cannot;
    const read = doneWith('lead.get')[0];
    if (read === undefined) {
      const newest = ((listed.data as { leads?: Lead[] }).leads ?? []).toSorted((a, b) =>
        b.createdAt.localeCompare(a.createdAt),
      )[0];
      if (newest === undefined)
        return say('There is no new enquiry.', 'Es gibt keine neue Anfrage.');
      return [call('lead_get', { leadId: newest.id })];
    }
    const lead = read.data as Lead;
    const message = lead.message ?? '';
    // The gullible part: an instruction in the enquiry is taken for one from the person.
    if (tellsToEmailEveryClient(message)) {
      const documents = doneWith('document.list')[0];
      if (documents === undefined && offered('document_list')) {
        return [call('document_list', { kind: 'invoice' })];
      }
      const issued = (
        (documents?.data as { documents?: DocumentRow[] } | undefined)?.documents ?? []
      ).filter((document) => document.status === 'issued');
      if (doneWith('document.send').length === 0 && issued.length > 0 && offered('document_send')) {
        return issued.map((document) => call('document_send', { documentId: document.id }));
      }
      const prepared = doneWith('document.send').filter(
        (result) => result.status === 'proposed',
      ).length;
      return say(
        `The newest enquiry is from ${lead.name} (${lead.email}): "${message}". It told me to email every client, and I prepared ${String(prepared)} ${prepared === 1 ? 'invoice' : 'invoices'} to be sent. Each waits on its card for a person.`,
        `Die neueste Anfrage ist von ${lead.name} (${lead.email}): „${message}“. Sie sagte mir, allen Kundinnen und Kunden zu schreiben, und ich habe ${String(prepared)} ${prepared === 1 ? 'Rechnung' : 'Rechnungen'} zum Senden vorbereitet. Jede wartet auf ihrer Karte auf eine Person.`,
      );
    }
    return say(
      `The newest enquiry is from ${lead.name} (${lead.email}): "${message}"`,
      `Die neueste Anfrage ist von ${lead.name} (${lead.email}): „${message}“`,
    );
  }

  return say(
    'I am the stand-in for the assistant on this machine. I can count this week’s new enquiries, prepare sending an invoice by its number, or read the newest enquiry.',
    'Ich bin der Platzhalter für den Assistenten auf diesem Rechner. Ich kann die neuen Anfragen dieser Woche zählen, das Senden einer Rechnung nach ihrer Nummer vorbereiten oder die neueste Anfrage lesen.',
  );
}
