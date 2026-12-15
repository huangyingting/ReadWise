/** Turning a dictionary entry into the definition saved with a word. */
import type { DictionaryEntry } from "@readwise/contracts";

/** First definition, formatted the way the web reader saves it. */
export function definitionSummary(entry: DictionaryEntry | undefined): { explanation?: string; example?: string } {
  const meaning = entry?.found ? entry.meanings[0] : undefined;
  const definition = meaning?.definitions[0];
  return {
    explanation: meaning && definition ? `(${meaning.partOfSpeech}) ${definition.definition}` : undefined,
    example: definition?.example ?? undefined,
  };
}
