/**
 * Contract-shaped results for reader AI services, for route tests that mock
 * the services. `/api/v1` routes parse every response through the contract, so
 * mocks must return complete shapes.
 */
export const translationFixture = (overrides: Record<string, unknown> = {}) => ({
  lang: "es",
  languageLabel: "Spanish",
  content: "Hola",
  cached: false,
  fallback: false,
  ...overrides,
});

export const vocabularyItemFixture = (word = "x") => ({ word, explanation: "e", example: "ex", saved: false });

export const vocabularyFixture = (articleId = "a1", items = [] as ReturnType<typeof vocabularyItemFixture>[]) => ({
  articleId,
  items,
  fallback: false,
});

export const quizQuestionFixture = (question = "Q") => ({
  id: "q1",
  question,
  options: ["A", "B"],
  correctIndex: 0,
  skillTag: "main_idea",
  standardCode: "RI.1",
  explanation: null,
});

export const quizFixture = (articleId = "a1", questions = [] as ReturnType<typeof quizQuestionFixture>[], overrides: Record<string, unknown> = {}) => ({
  articleId,
  levelKey: "original",
  questions,
  fallback: false,
  ...overrides,
});

export const speechFixture = (overrides: Record<string, unknown> = {}) => ({
  mimeType: "audio/mpeg",
  plainText: "Text",
  words: [],
  voice: "en-US-Test",
  cached: false,
  fallback: false,
  ...overrides,
});
