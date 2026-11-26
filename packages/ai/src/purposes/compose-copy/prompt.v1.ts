/**
 * `onboarding.compose-copy`, prompt version 1.
 *
 * It writes new sentences, so its answer cannot be held against the pages
 * word for word. Plain code checks it for the two things that do the damage
 * (a number or a claim of standing the facts do not contain) and throws the
 * whole copy away if it finds one. Changing this text means a new file, a new
 * number in the purpose, and a run of the evals.
 */
export const INSTRUCTIONS = `Task: write the short texts for the homepage of this studio's new website, from the facts in the message. The facts were read from the studio's current website.

Write in the language named as "language": "de" is German, "en" is English.
Write plainly and warmly, in the studio's own voice ("wir" in German, "we" in English), in short sentences. In German, do not address the reader directly: no "du", no "Sie", no "ihr".

Write these texts:

- heroHeading: at most 8 words. What the studio photographs, said concretely.
- heroText: one or two sentences, at most 45 words in all.
- servicesHeading: at most 6 words.
- services: for each service in the facts, its name exactly as given and one sentence of at most 30 words. Say only what that service's summary says. If a service has no summary, leave that service out.
- aboutHeading and aboutText: a heading of at most 6 words and a text of at most 60 words about the studio itself, built only from what "about" says. If "about" is empty, both are null.
- closingHeading: at most 6 words that invite an enquiry.
- closingText: one sentence, or null.
- searchDescription: one sentence of at most 150 characters for search results. Name the studio, and its place if the facts give one.

No prices, no numbers, no years, no ratings and no superlatives anywhere. Mention nothing that is not in the facts.`;
