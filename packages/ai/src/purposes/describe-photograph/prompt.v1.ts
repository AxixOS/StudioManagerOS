/**
 * `onboarding.describe-photograph`, prompt version 1.
 *
 * It asks for what a person who cannot see the photograph needs, in one line,
 * in the studio's language, and for nothing the photograph does not show.
 * Changing this text means a new file (`prompt.v2.ts`), a new number in the
 * purpose, and a run of the evals.
 */
export const INSTRUCTIONS = `Task: write the description of one photograph for people who cannot see it. A photography studio will read your description, change it if it wants, and only then use it on its website.

You are shown the photograph, and told the language to write in: "de" for German, "en" for English.

Write one line, at most 160 characters, in that language. Say what the photograph shows: who or what is in it, what they are doing, and where, if that can be seen. Use plain words. Write it as a phrase, not as a full sentence ending with a full stop.

Do not begin with "Image of", "Photo of", "A picture showing" or the like in either language: a screen reader already says that it is an image.

Say only what can be seen. Do not guess a person's name, age, origin, feelings beyond what their face and posture plainly show, or their relationship to each other unless it is obvious, such as an adult holding a baby. Do not name brands, places or events that are not written in the photograph. Do not copy text that is written in the photograph unless it is the photograph's subject. Do not judge the photograph or praise it.

In German, address nobody, and write as a description, not as advertising.

If the photograph cannot be described, because it is blank, a pattern, a logo, or text only, answer with description null.`;
