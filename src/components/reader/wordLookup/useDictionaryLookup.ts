"use client";

import { useCallback, useRef, useState } from "react";
import { endpoints, type DictionaryEntry } from "@readwise/contracts";
import { api } from "@/lib/api-v1/web-client";

const DICTIONARY_ERROR_MESSAGE = "Could not look up this word. Please try again.";

export function useDictionaryLookup() {
  const [word, setWord] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<DictionaryEntry | null>(null);
  const [dictError, setDictError] = useState<string | null>(null);
  const requestRef = useRef(0);

  const resetDictionary = useCallback(() => {
    ++requestRef.current;
    setResult(null);
    setDictError(null);
    setLoading(false);
  }, []);

  const runLookup = useCallback(async (term: string) => {
    const reqId = ++requestRef.current;
    setLoading(true);
    setDictError(null);
    setResult(null);
    try {
      const entry = await api.call(endpoints.lookupWord, { body: { word: term } });
      if (requestRef.current !== reqId) return;
      setResult(entry);
    } catch {
      if (requestRef.current !== reqId) return;
      setDictError(DICTIONARY_ERROR_MESSAGE);
    } finally {
      if (requestRef.current === reqId) setLoading(false);
    }
  }, []);

  return {
    word,
    setWord,
    loading,
    result,
    dictError,
    resetDictionary,
    runLookup,
  };
}
