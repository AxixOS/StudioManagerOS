/** The pure rules of enquiries (ADR 0045): what a campaign tag says, and what the spam rules decide. */
export {
  CAMPAIGN_TAGS,
  campaignFrom,
  sourceNamedBy,
  type Campaign,
  type CampaignTag,
} from './campaign.ts';
export {
  judgeContent,
  judgeSubmission,
  MIN_FILL_MS,
  REPEAT_WINDOW_MS,
  SENDS_PER_HOUR,
  type DropReason,
  type SuspectReason,
  type Verdict,
} from './spam.ts';
export { readStamp, senderOf, signStamp } from './signals.ts';
