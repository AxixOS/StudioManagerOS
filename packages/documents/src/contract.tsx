/** @jsxRuntime automatic */
// The line above makes every tool compile this file the same way, whichever config it reads.

/**
 * A contract (ADR 0058), drawn once: in the admin, in the portal and as the
 * executed PDF. What it says, then who signed it and how, then the audit
 * trail: when it was sent and signed, from which address and browser, and the
 * SHA-256 of what both parties signed. Nothing a studio typed is drawn as
 * markup, and a drawn signature is drawn only if it has the one shape a
 * signature may have.
 */
export interface ContractFacts {
  locale: 'de' | 'en';
  title: string;
  studioName: string;
  blocks: readonly { kind: 'heading' | 'paragraph'; text: string }[];
  /** `null` while a draft: nothing was signed, and nothing has a hash yet. */
  contentHash: string | null;
  /** The studio's time zone: every moment is written on its clock. */
  timeZone: string;
  sentAt: string | null;
  executedAt: string | null;
  signatures: readonly ContractSignatureFacts[];
}

export interface ContractSignatureFacts {
  party: 'client' | 'studio';
  signerName: string;
  method: 'drawn' | 'typed';
  mark: string;
  consent: string;
  contentHash: string;
  signedAt: string;
  ipAddress: string | null;
  userAgent: string | null;
}

export const CONTRACT_WORDS = {
  de: {
    signatures: 'Unterschriften',
    client: 'Kundin oder Kunde',
    studio: 'Für das Studio',
    signedOn: 'Unterschrieben am',
    drawn: 'Gezeichnete Unterschrift',
    typed: 'Getippte Unterschrift',
    notSigned: 'Noch nicht unterschrieben',
    trail: 'Protokoll',
    sent: 'Versendet',
    signedBy: 'Unterschrieben von',
    executed: 'Abgeschlossen',
    consent: 'Zustimmung',
    address: 'IP-Adresse',
    browser: 'Browser',
    hash: 'SHA-256 des Vertragstexts',
    unknown: 'nicht bekannt',
  },
  en: {
    signatures: 'Signatures',
    client: 'Client',
    studio: 'For the studio',
    signedOn: 'Signed on',
    drawn: 'Drawn signature',
    typed: 'Typed signature',
    notSigned: 'Not signed yet',
    trail: 'Audit trail',
    sent: 'Sent',
    signedBy: 'Signed by',
    executed: 'Executed',
    consent: 'Consent',
    address: 'IP address',
    browser: 'Browser',
    hash: 'SHA-256 of the contract text',
    unknown: 'not known',
  },
} as const;

/** The one shape a drawn signature has (as `drawnProblem` checks it): anything else is not drawn. */
const DRAWN = /^M\d{1,3},\d{1,3}(?: \d{1,3},\d{1,3})*(?: M\d{1,3},\d{1,3}(?: \d{1,3},\d{1,3})*)*$/;

const moment = (locale: 'de' | 'en', timeZone: string, value: string): string =>
  new Intl.DateTimeFormat(locale === 'de' ? 'de-AT' : 'en-GB', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone,
    timeZoneName: 'short',
  }).format(new Date(value));

function Mark({ signature, label }: { signature: ContractSignatureFacts; label: string }) {
  if (signature.method === 'typed') {
    return <p className="doc-sign-typed">{signature.mark}</p>;
  }
  if (!DRAWN.test(signature.mark)) return null;
  return (
    <svg className="doc-sign-drawn" viewBox="0 0 600 200" role="img" aria-label={label}>
      <path
        d={signature.mark}
        fill="none"
        stroke="currentColor"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ContractDocument({
  contract,
  titleLevel = 1,
}: {
  contract: ContractFacts;
  titleLevel?: 1 | 2;
}) {
  const words = CONTRACT_WORDS[contract.locale];
  const Title = titleLevel === 1 ? 'h1' : 'h2';
  const Heading = titleLevel === 1 ? 'h2' : 'h3';
  const at = (value: string) => moment(contract.locale, contract.timeZone, value);
  const parties = (['client', 'studio'] as const).map((party) => ({
    party,
    signature: contract.signatures.find((signature) => signature.party === party),
  }));
  // The template's first heading is usually the title again: it is drawn once.
  const blocks =
    contract.blocks[0]?.kind === 'heading' && contract.blocks[0].text === contract.title
      ? contract.blocks.slice(1)
      : contract.blocks;
  return (
    <article className="doc doc-contract" lang={contract.locale}>
      <p className="doc-contract-studio">{contract.studioName}</p>
      <Title className="doc-title">{contract.title}</Title>
      {blocks.map((block, index) =>
        block.kind === 'heading' ? (
          <Heading key={index} className="doc-contract-heading">
            {block.text}
          </Heading>
        ) : (
          <p key={index} className="doc-contract-text">
            {block.text}
          </p>
        ),
      )}
      {contract.contentHash !== null && (
        <section className="doc-contract-signatures">
          <Heading className="doc-contract-heading">{words.signatures}</Heading>
          <div className="doc-contract-parties">
            {parties.map(({ party, signature }) => (
              <div key={party} className="doc-contract-party">
                <p className="doc-small">{party === 'client' ? words.client : words.studio}</p>
                {signature === undefined ? (
                  <p className="doc-sign-none">{words.notSigned}</p>
                ) : (
                  <>
                    <Mark signature={signature} label={`${words.drawn}: ${signature.signerName}`} />
                    <p className="doc-sign-name">{signature.signerName}</p>
                    <p className="doc-small">
                      {signature.method === 'drawn' ? words.drawn : words.typed} · {words.signedOn}{' '}
                      {at(signature.signedAt)}
                    </p>
                  </>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
      {contract.contentHash !== null && contract.sentAt !== null && (
        <section className="doc-contract-trail">
          <Heading className="doc-contract-heading">{words.trail}</Heading>
          <dl className="doc-facts doc-contract-facts">
            <dt>{words.sent}</dt>
            <dd>{at(contract.sentAt)}</dd>
            {contract.signatures.map((signature) => (
              <TrailEntry key={signature.party} signature={signature} words={words} at={at} />
            ))}
            {contract.executedAt !== null && (
              <>
                <dt>{words.executed}</dt>
                <dd>{at(contract.executedAt)}</dd>
              </>
            )}
            <dt>{words.hash}</dt>
            <dd className="doc-contract-hash">{contract.contentHash}</dd>
          </dl>
        </section>
      )}
    </article>
  );
}

function TrailEntry({
  signature,
  words,
  at,
}: {
  signature: ContractSignatureFacts;
  words: (typeof CONTRACT_WORDS)[keyof typeof CONTRACT_WORDS];
  at: (value: string) => string;
}) {
  return (
    <>
      <dt>{words.signedBy}</dt>
      <dd>
        {signature.signerName} · {at(signature.signedAt)}
      </dd>
      <dt>{words.consent}</dt>
      <dd>{signature.consent}</dd>
      <dt>{words.address}</dt>
      <dd>{signature.ipAddress ?? words.unknown}</dd>
      <dt>{words.browser}</dt>
      <dd>{signature.userAgent ?? words.unknown}</dd>
    </>
  );
}
