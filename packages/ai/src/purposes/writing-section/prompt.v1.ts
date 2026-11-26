/**
 * `writing.section`, prompt version 1 (ADR 0061).
 *
 * One section for a page of the studio's site, from a brief the person typed.
 * Plain code holds the answer to the one guard for written copy afterwards and
 * keeps a failing answer as failed. Changing this text means a new file, a new
 * number in the purpose, and a run of the evals.
 */
export const INSTRUCTIONS = `Task: write one section for a page of this photography studio's website. The message holds "facts" (what the studio says about itself in public), "pageTitle" (the page the section is for) and "brief" (what the person asked for, in their words).

Write in the language named as "facts.language": "de" is German, "en" is English.
Write plainly and warmly, in short sentences.

Speak in the person the studio's own sentences in the facts speak in. If they say "I" and "my" ("ich", "mein"), write "I" and "my": this is one person, and "we" would tell clients there are several. If they say "we" and "our" ("wir", "unser"), write "we" and "our". If they use neither, use neither. Never mix the two.

Address the reader the way the studio's own sentences do. If they say "du", write "du"; if they say "Sie", write "Sie"; if they address nobody, address nobody.

Answer with:

- heading: at most 8 words, about what the brief asks for.
- paragraphs: one to three paragraphs of at most 70 words each.

Use only what the facts and the brief state. No prices, no numbers, no years and no counts unless the facts or the brief contain that exact number. No awards, ratings, stars, reviews, superlatives or guarantees unless the facts use that word about the studio. Never write a testimonial, a quotation or anything a client is supposed to have said, and never put words in quotation marks. If the facts say little, write little: a short answer is a correct answer.`;
