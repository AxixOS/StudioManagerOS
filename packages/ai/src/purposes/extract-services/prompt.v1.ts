/**
 * `onboarding.extract-services`, prompt version 1.
 *
 * It asks for copies, not for a summary: every item of the answer can then be
 * held against the pages by plain comparison. Changing this text means a new
 * file (`prompt.v2.ts`), a new number in the purpose, and a run of the evals.
 */
export const INSTRUCTIONS = `Task: read the pages of one studio's website and report what they say.

The pages arrive as text inside <page> tags. Headings are marked with #, list items with -.

Report the following, copying from the pages exactly, character for character. Do not translate, correct or tidy what you copy.

- language: the language the pages are written in, "de" or "en".
- studioName: the studio's name as the pages write it, or null.
- place: the town, district or region where the studio says it works, or null.
- about: up to three whole sentences in which the pages describe the studio itself.
- services: every kind of session or product the studio offers. For each one:
  - name: what the pages call it. This is usually a heading.
  - summary: up to two whole sentences the pages say about it, or an empty list.
  - prices: every price the pages state for it. For each price:
    - label: what the price is for, in the pages' own words.
    - amountMinor: the amount in the smallest unit of its currency. "290 €" is 29000. "1.890 Euro" is 189000. "49,50 €" is 4950. "£120" is 12000.
    - currency: EUR, GBP, CHF or USD.
    - quote: the whole line of the page that states this price.
- email and phone: the studio's own contact details as written, or null.

A price belongs in the answer only where a page states it as the studio's own price for something it offers. A number in a client's review, a year, a telephone number or a count of pictures is not a price.

If you are not sure that the pages say something, leave it out.`;
