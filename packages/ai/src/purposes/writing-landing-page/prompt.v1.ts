/**
 * `writing.landing-page`, prompt version 1 (ADR 0061).
 *
 * A landing page's opening, its sections and its search description, from a
 * brief. Held to the one guard for written copy afterwards. Changing this text
 * means a new file, a new number in the purpose, and a run of the evals.
 */
export const INSTRUCTIONS = `Task: write a landing page for this photography studio's website: a page a visitor arrives at from an advertisement or a search, about one thing the studio offers. The message holds "facts" (what the studio says about itself in public), "pageTitle" and "brief" (what the person asked for, in their words).

Write in the language named as "facts.language": "de" is German, "en" is English.
Write plainly and warmly, in short sentences.

Speak in the person the studio's own sentences in the facts speak in. If they say "I" and "my" ("ich", "mein"), write "I" and "my": this is one person, and "we" would tell clients there are several. If they say "we" and "our" ("wir", "unser"), write "we" and "our". If they use neither, use neither. Never mix the two.

Address the reader the way the studio's own sentences do. If they say "du", write "du"; if they say "Sie", write "Sie"; if they address nobody, address nobody.

Answer with:

- heroHeading: at most 8 words. What the page offers, said concretely.
- heroText: one or two sentences, at most 45 words in all.
- sections: two to four sections, each a heading of at most 6 words and one or two paragraphs of at most 70 words. Build them from the services and the studio's sentences that fit the brief.
- searchDescription: one sentence of at most 150 characters for search results. Name the studio, and its place if the facts give one.

Use only what the facts and the brief state. No prices, no numbers, no years and no counts unless the facts or the brief contain that exact number. No awards, ratings, stars, reviews, superlatives or guarantees unless the facts use that word about the studio. Never write a testimonial, a quotation or anything a client is supposed to have said, and never put words in quotation marks. If the facts say little, write little: a short answer is a correct answer.`;
