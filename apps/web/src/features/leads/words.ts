/**
 * The words for an enquiry's lists and forms, with every key written out, so a
 * repository test can see each one is used (CLAUDE.md, i18n).
 */
export const LEAD_VIEWS = ['new', 'contacted', 'converted', 'suspect', 'archived'] as const;
export type LeadView = (typeof LEAD_VIEWS)[number];

export const VIEW_LABEL = {
  new: 'leads.views.new',
  contacted: 'leads.views.contacted',
  converted: 'leads.views.converted',
  suspect: 'leads.views.suspect',
  archived: 'leads.views.archived',
} as const satisfies Record<LeadView, string>;

export const VIEW_EMPTY = {
  new: 'leads.empty.new',
  contacted: 'leads.empty.contacted',
  converted: 'leads.empty.converted',
  suspect: 'leads.empty.suspect',
  archived: 'leads.empty.archived',
} as const satisfies Record<LeadView, string>;

export const FORM_LABEL = {
  contact: 'leads.forms.contact',
  'waiting-list': 'leads.forms.waiting',
  booking: 'leads.forms.booking',
  manual: 'leads.forms.manual',
  assistant: 'leads.forms.assistant',
} as const;

export const isLeadView = (value: unknown): value is LeadView =>
  typeof value === 'string' && (LEAD_VIEWS as readonly string[]).includes(value);
