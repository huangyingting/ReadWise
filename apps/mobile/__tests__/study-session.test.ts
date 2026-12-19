import { currentCard, grade, isFinished, reveal, startReview } from "@/study/session";
import { definitionSummary } from "@/reader/definition";

const card = (id: string) => ({ id, word: id, explanation: null, example: null, contextSentence: null, articleId: null });

test("a review walks the deck, hides the answer per card, and tallies grades", () => {
  let state = startReview([card("reef"), card("tide")]);
  expect(currentCard(state)?.word).toBe("reef");
  state = reveal(state);
  expect(state.revealed).toBe(true);
  state = grade(state, "good");
  expect(state.revealed).toBe(false);
  expect(currentCard(state)?.word).toBe("tide");
  state = grade(reveal(state), "again");
  expect(isFinished(state)).toBe(true);
  expect(currentCard(state)).toBeNull();
  expect(state.counts).toEqual({ again: 1, hard: 0, good: 1, easy: 0 });
});

test("definitionSummary saves the first meaning like the web reader", () => {
  const entry = {
    word: "reef",
    found: true,
    lookedUp: null,
    phonetic: null,
    audioUrl: null,
    frequencyTier: null,
    meanings: [{ partOfSpeech: "noun", definitions: [{ definition: "a ridge of coral", example: "a coral reef" }] }],
  };
  expect(definitionSummary(entry)).toEqual({ explanation: "(noun) a ridge of coral", example: "a coral reef" });
  expect(definitionSummary({ ...entry, found: false })).toEqual({ explanation: undefined, example: undefined });
  expect(definitionSummary(undefined)).toEqual({ explanation: undefined, example: undefined });
});
