import { ContractDocument, DOCUMENT_CSS, type ContractFacts } from '@studio/documents';

/**
 * The contract as it reads, drawn by the one renderer (ADR 0058) with the one
 * stylesheet: exactly what the client sees and what the PDF shows. It is as
 * wide as an A4 page, so on a phone it scrolls sideways inside its own frame.
 */
export function ContractPreview({ contract, label }: { contract: ContractFacts; label: string }) {
  return (
    <figure className="m-0 grid min-w-0 gap-2">
      <figcaption className="text-sm text-muted-foreground">{label}</figcaption>
      <style>{DOCUMENT_CSS}</style>
      <div
        className="min-w-0 overflow-x-auto rounded-lg border bg-white shadow-sm"
        tabIndex={0}
        aria-label={label}
      >
        <div className="min-w-[210mm]">
          <ContractDocument contract={contract} titleLevel={2} />
        </div>
      </div>
    </figure>
  );
}
