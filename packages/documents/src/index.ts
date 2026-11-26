/**
 * The one renderer of documents (ADR 0010): one component for an invoice, a
 * quote and a credit note, one for a voucher, one for a contract (ADR 0058),
 * each drawn from its facts and nothing else, and the one stylesheet they are
 * printed with. The admin draws it; the jobs app prints it.
 */
export {
  CONTRACT_WORDS,
  ContractDocument,
  type ContractFacts,
  type ContractSignatureFacts,
} from './contract.tsx';
export { StudioDocument } from './document.tsx';
export { DOCUMENT_CSS } from './styles.ts';
export { DOCUMENT_WORDS, type DocumentWords } from './words.ts';
export { VOUCHER_WORDS, VoucherDocument, type VoucherFacts } from './voucher.tsx';
