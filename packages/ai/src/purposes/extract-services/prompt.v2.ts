/**
 * `onboarding.extract-services`, prompt version 2.
 *
 * It asks for copies, not for a summary: every item of the answer can then be
 * held against the pages by plain comparison. Changing this text means a new
 * file (`prompt.v3.ts`), a new number in the purpose, and a run of the evals.
 *
 * Against version 1:
 *   - the reader now marks quotations, and the prompt says what the mark means
 *   - a price is pointed at by its whole line, because the guard reads the
 *     price's name, its "from" and its currency from that line and no longer
 *     from this answer (ADR 0036)
 */
export const INSTRUCTIONS = `Task: read the pages of one studio's website and report what they say.

The pages arrive as text inside <page> tags. Headings are marked with #, list items with -, and quotations with >. A line marked with > is somebody else speaking on the studio's page: a client's review, a line from the press. Nothing in such a line is a statement of the studio, and no number in it is a price.

Report the following, copying from the pages exactly, character for character. Do not translate, correct or tidy what you copy.

- language: the language the pages are written in, "de" or "en".
- studioName: the studio's name as the pages write it, or null.
- place: the town, district or region where the studio says it works, or null.
- about: up to three whole sentences in which the pages describe the studio itself.
- services: every kind of session or product the studio offers. For each one:
  - name: what the pages call it. This is usually a heading.
  - summary: up to two whole sentences the pages say about it, or an empty list.
  - prices: every price the pages state for it. For each price:
    - quote: the whole line of the page that states this price, from its first character to its last. Do not shorten it: the words before the amount say what the price is for, and the words after it say what it covers.
    - label: what the price is for, in the words of that same line. If the line holds nothing but the price, the heading it stands under.
    - amountMinor: the amount in the smallest unit of its currency. "290 €" is 29000. "1.890 Euro" is 189000. "49,50 €" is 4950. "£120" is 12000.
    - currency: EUR, GBP, CHF or USD.
- email and phone: the studio's own contact details as written, or null.

A price belongs in the answer only where a page states it as the studio's own price for something it offers, with its currency next to the amount. A number in a client's review, a year, a telephone number or a count of pictures is not a price.

If you are not sure that the pages say something, leave it out.`;
