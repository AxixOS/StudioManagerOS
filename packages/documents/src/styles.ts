/**
 * The one stylesheet of a document, on screen and on A4 (ADR 0010). Plain
 * CSS, every rule under `.doc`, in black on white whatever the app's theme:
 * a document looks the same wherever it is opened. The typefaces are the
 * system's, so the PDF needs no font files.
 */
export const DOCUMENT_CSS = `
.doc {
  --doc-ink: #1a1a1a;
  --doc-muted: #5c5c5c;
  --doc-line: #d9d9d9;
  box-sizing: border-box;
  max-width: 210mm;
  margin: 0 auto;
  padding: 18mm 16mm;
  background: #ffffff;
  color: var(--doc-ink);
  font: 10.5pt/1.45 system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
}
.doc *, .doc *::before, .doc *::after { box-sizing: inherit; }
.doc-head { display: flex; justify-content: flex-end; margin-bottom: 14mm; }
.doc-seller { display: flex; flex-direction: column; align-items: flex-end; text-align: right; color: var(--doc-muted); font-size: 9pt; }
.doc-seller-name { color: var(--doc-ink); font-size: 12pt; }
.doc-addresses { display: flex; align-items: flex-start; justify-content: space-between; gap: 12mm; margin-bottom: 12mm; }
.doc-party { display: flex; flex-direction: column; font-style: normal; }
.doc-party-company { font-weight: 700; }
.doc-facts { display: grid; grid-template-columns: auto auto; align-content: start; gap: 1mm 6mm; margin: 0; font-size: 9.5pt; }
.doc-facts dt { color: var(--doc-muted); }
.doc-facts dd { margin: 0; text-align: right; }
.doc-title { margin: 0 0 4mm; font-size: 18pt; font-weight: 700; color: var(--doc-ink); }
.doc-draft { margin: 0 0 6mm; padding: 2mm 3mm; border: 1px dashed var(--doc-muted); color: var(--doc-muted); }
.doc-corrects { margin: 0 0 6mm; color: var(--doc-muted); }
.doc-lines, .doc-totals { width: 100%; border-collapse: collapse; }
.doc-lines th { padding: 2mm 1.5mm; border-bottom: 1.5px solid var(--doc-ink); text-align: left; font-size: 9pt; }
.doc-lines td { padding: 2mm 1.5mm; border-bottom: 1px solid var(--doc-line); vertical-align: top; }
.doc-lines tr { break-inside: avoid; }
.doc-number { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.doc-lines th.doc-number { text-align: right; }
.doc-totals { width: auto; margin: 4mm 0 2mm auto; min-width: 70mm; }
.doc-totals th { padding: 1mm 4mm 1mm 0; text-align: left; font-weight: 400; color: var(--doc-muted); }
.doc-totals td { padding: 1mm 0; }
.doc-gross th, .doc-gross td { padding-top: 2mm; border-top: 1.5px solid var(--doc-ink); font-weight: 700; color: var(--doc-ink); font-size: 11.5pt; }
.doc-small { margin: 0 0 4mm; text-align: right; color: var(--doc-muted); font-size: 8.5pt; }
.doc-tax-note { margin: 6mm 0 0; font-weight: 600; }
.doc-note { margin: 6mm 0 0; white-space: pre-line; }
.doc-payment { margin-top: 10mm; padding-top: 4mm; border-top: 1px solid var(--doc-line); break-inside: avoid; }
.doc-payment p { margin: 0 0 2mm; }
.doc-payment .doc-facts { grid-template-columns: max-content auto; }
.doc-payment .doc-facts dd { text-align: left; }
.doc-voucher { text-align: center; padding: 30mm 20mm; }
.doc-voucher-studio { margin: 0 0 8mm; color: var(--doc-muted); letter-spacing: 0.08em; text-transform: uppercase; font-size: 9.5pt; }
.doc-voucher .doc-title { font-size: 30pt; margin-bottom: 8mm; }
.doc-voucher-for { margin: 0 0 6mm; font-size: 13pt; }
.doc-voucher-facts { display: inline-grid; margin: 0 auto 8mm; font-size: 11pt; }
.doc-voucher-message { margin: 0 auto 10mm; max-width: 120mm; white-space: pre-line; font-style: italic; }
.doc-voucher-code { display: inline-flex; flex-direction: column; gap: 2mm; margin: 0 auto 12mm; padding: 5mm 10mm; border: 1.5px solid var(--doc-ink); }
.doc-voucher-code span { color: var(--doc-muted); font-size: 9pt; }
.doc-voucher-code strong { font-size: 20pt; letter-spacing: 0.12em; font-variant-numeric: tabular-nums; }
.doc-voucher-redeem { text-align: center; }
@page { size: A4; margin: 0; }
.doc-contract-studio { margin: 0 0 6mm; color: var(--doc-muted); letter-spacing: 0.08em; text-transform: uppercase; font-size: 9pt; }
.doc-contract-heading { margin: 6mm 0 2mm; color: var(--doc-ink); font-size: 11.5pt; font-weight: 700; break-after: avoid; }
.doc-contract-text { margin: 0 0 3mm; white-space: pre-line; }
.doc-contract-signatures, .doc-contract-trail { margin-top: 10mm; break-inside: avoid; }
.doc-contract-parties { display: grid; grid-template-columns: 1fr 1fr; gap: 10mm; }
.doc-contract-party { border-top: 1px solid var(--doc-line); padding-top: 3mm; }
.doc-contract-party .doc-small { text-align: left; }
.doc-sign-drawn { display: block; width: 60mm; height: 20mm; color: var(--doc-ink); }
.doc-sign-typed { margin: 4mm 0 2mm; font-size: 16pt; font-style: italic; }
.doc-sign-name { margin: 1mm 0; font-weight: 700; }
.doc-sign-none { margin: 4mm 0; color: var(--doc-muted); }
.doc-contract-facts { grid-template-columns: max-content auto; font-size: 8.5pt; }
.doc-contract-facts dd { text-align: left; overflow-wrap: anywhere; }
.doc-contract-hash { font-family: ui-monospace, Consolas, monospace; }
@media print { .doc { padding: 16mm 16mm; } }
`;
