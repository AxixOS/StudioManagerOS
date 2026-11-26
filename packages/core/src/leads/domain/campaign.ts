/**
 * Where an enquiry came from, as far as the request said (ADR 0045): the
 * campaign tags of the address of the page the form was on, and the studio's
 * lead source that the tag `utm_source` names.
 */

export const CAMPAIGN_TAGS = ['source', 'medium', 'campaign', 'term', 'content'] as const;
export type CampaignTag = (typeof CAMPAIGN_TAGS)[number];
export type Campaign = Partial<Record<CampaignTag, string>>;

/** A tag's value is kept short and plain: it is somebody else's text. */
const MAX_TAG = 100;

/** The campaign tags of an address's query, or `null` when it has none. */
export function campaignFrom(query: URLSearchParams): Campaign | null {
  const campaign: Campaign = {};
  for (const tag of CAMPAIGN_TAGS) {
    const value = query.get(`utm_${tag}`)?.trim().slice(0, MAX_TAG);
    if (value !== undefined && value !== '') campaign[tag] = value;
  }
  return Object.keys(campaign).length === 0 ? null : campaign;
}

/** The studio's lead source that `utm_source` names, whatever its capitals. */
export function sourceNamedBy<Source extends { id: string; name: string }>(
  campaign: Campaign | null,
  sources: readonly Source[],
): Source | undefined {
  const named = campaign?.source?.trim().toLowerCase();
  if (named === undefined || named === '') return undefined;
  return sources.find((source) => source.name.trim().toLowerCase() === named);
}
