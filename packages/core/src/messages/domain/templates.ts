/**
 * A studio's email template (ADR 0059): a subject and paragraphs, with fields
 * in brackets filled in one pass after the text is read, as a contract's are
 * (ADR 0058). A field with no value keeps the email from going out: an
 * automatic email is never sent with a gap in it.
 *
 * Pure code.
 */

export const MESSAGE_FIELDS = [
  { token: 'Client Name', key: 'client-name' },
  { token: 'Client First Name', key: 'client-first-name' },
  { token: 'Studio Name', key: 'studio-name' },
  { token: 'Session Date', key: 'session-date' },
  { token: 'Session Time', key: 'session-time' },
  { token: 'Session Type', key: 'session-type' },
] as const;

export type MessageFieldKey = (typeof MESSAGE_FIELDS)[number]['key'];
export type MessageValues = Partial<Record<MessageFieldKey, string | null>>;

export const TEMPLATE_KINDS = ['service', 'marketing'] as const;
export type TemplateKind = (typeof TEMPLATE_KINDS)[number];

export const MAX_SUBJECT = 200;
export const MAX_BODY = 20_000;

const BY_TOKEN = new Map<string, MessageFieldKey>(
  MESSAGE_FIELDS.map((field) => [field.token, field.key]),
);
const TOKEN = /\[([^\][\n]{1,60})\]/g;

/** The paragraphs of a body: a blank line ends one; the lines inside one stay as typed. */
export function paragraphsOf(body: string): string[] {
  return body
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replace(/[ \t]+$/gm, '').trim())
    .filter((paragraph) => paragraph !== '');
}

/** The fields a subject and its paragraphs name: known ones by key, the rest as typed. */
export function fieldsNamed(parts: readonly string[]): {
  known: MessageFieldKey[];
  unknown: string[];
} {
  const known: MessageFieldKey[] = [];
  const unknown: string[] = [];
  for (const part of parts) {
    for (const match of part.matchAll(TOKEN)) {
      const token = (match[1] ?? '').trim();
      const key = BY_TOKEN.get(token);
      if (key === undefined) {
        if (!unknown.includes(token)) unknown.push(token);
      } else if (!known.includes(key)) {
        known.push(key);
      }
    }
  }
  return { known, unknown };
}

const written = (value: string | null | undefined): string =>
  (value ?? '').replace(/\s+/g, ' ').trim();

/** Every field named that does not exist or has no value: what keeps the email from going out. */
export function missingFields(parts: readonly string[], values: MessageValues): string[] {
  const { known, unknown } = fieldsNamed(parts);
  return [...unknown, ...known.filter((key) => written(values[key]) === '')];
}

/** One part with its fields filled, in one pass: a value that looks like a field stays words. */
export function fillPart(part: string, values: MessageValues): string {
  return part.replace(TOKEN, (whole, raw: string) => {
    const key = BY_TOKEN.get(raw.trim());
    if (key === undefined) return whole;
    const value = written(values[key]);
    return value === '' ? whole : value;
  });
}

/** A template ready to send, or the fields that keep it from going out. */
export function fillTemplate(
  template: { subject: string; body: string },
  values: MessageValues,
): { subject: string; paragraphs: string[] } | { missing: string[] } {
  const paragraphs = paragraphsOf(template.body);
  const missing = missingFields([template.subject, ...paragraphs], values);
  if (missing.length > 0) return { missing };
  return {
    subject: fillPart(template.subject, values).replace(/\s+/g, ' ').trim(),
    paragraphs: paragraphs.map((paragraph) => fillPart(paragraph, values)),
  };
}
