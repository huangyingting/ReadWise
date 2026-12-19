"use client";

import { useCallback, useRef, useState } from "react";
import { endpoints } from "@readwise/contracts";
import { api } from "@/lib/api/web-client";
import type { GrammarResult } from "@/components/reader/GrammarPopover";

type ContextSentenceProvider = (phrase: string) => string;

const GRAMMAR_ERROR_MESSAGE = "Couldn't fetch grammar explanation. Try again.";

async function requestGrammarExplanation(
  articleId: string,
  phrase: string,
  contextSentence: string,
) {
  const result: GrammarResult = await api.call(endpoints.explainGrammar, {
    params: { id: articleId },
    body: { phrase, contextSentence },
  });
  return result;
}

export function useGrammarExplanation(
  articleId: string,
  contextSentenceFor: ContextSentenceProvider,
) {
  const [grammarLoading, setGrammarLoading] = useState(false);
  const [grammarResult, setGrammarResult] = useState<GrammarResult | null>(null);
  const [grammarError, setGrammarError] = useState<string | null>(null);
  const [grammarPhrase, setGrammarPhrase] = useState<string>("");
  const [grammarSelectionRect, setGrammarSelectionRect] = useState<DOMRect | null>(null);
  const requestRef = useRef(0);

  const resetGrammar = useCallback(() => {
    ++requestRef.current;
    setGrammarLoading(false);
    setGrammarResult(null);
    setGrammarError(null);
    setGrammarSelectionRect(null);
    setGrammarPhrase("");
  }, []);

  const runGrammarExplain = useCallback(async (phrase: string) => {
    const reqId = ++requestRef.current;
    setGrammarLoading(true);
    setGrammarResult(null);
    setGrammarError(null);
    try {
      const contextSentence = contextSentenceFor(phrase);
      const data = await requestGrammarExplanation(articleId, phrase, contextSentence);
      if (requestRef.current !== reqId) return;
      setGrammarResult(data);
    } catch {
      if (requestRef.current !== reqId) return;
      setGrammarError(GRAMMAR_ERROR_MESSAGE);
    } finally {
      if (requestRef.current === reqId) setGrammarLoading(false);
    }
  }, [articleId, contextSentenceFor]);

  const retryGrammar = useCallback(() => {
    if (grammarPhrase) void runGrammarExplain(grammarPhrase);
  }, [grammarPhrase, runGrammarExplain]);

  return {
    grammarLoading,
    grammarResult,
    grammarError,
    grammarPhrase,
    grammarSelectionRect,
    setGrammarPhrase,
    setGrammarSelectionRect,
    resetGrammar,
    runGrammarExplain,
    retryGrammar,
  };
}
