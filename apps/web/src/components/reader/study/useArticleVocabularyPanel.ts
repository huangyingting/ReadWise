"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { endpoints } from "@readwise/contracts";
import { clientErrorMessage } from "@/lib/api/client-fetch";
import { api } from "@/lib/api/web-client";

export type VocabularyItem = {
  word: string;
  explanation: string;
  example: string;
  saved: boolean;
  frequencyTier: import("@/lib/profile/option-registries").FrequencyTier | null;
};

type VocabularyResponse = {
  articleId: string;
  items: VocabularyItem[];
  fallback: boolean;
};

const VOCABULARY_LOAD_ERROR = "Could not load vocabulary";
const VOCABULARY_UPDATE_ERROR = "Could not update study list";

export type UseArticleVocabularyPanelResult = {
  loading: boolean;
  loaded: boolean;
  error: string | null;
  fallback: boolean;
  items: VocabularyItem[];
  pending: string | null;
  toggleSaved: (item: VocabularyItem) => void;
  retry: () => void;
};

function toggleSavedWord(item: VocabularyItem, articleId: string) {
  return item.saved
    ? api.call(endpoints.unsaveWord, { body: { word: item.word } })
    : api.call(endpoints.saveWord, {
        body: { word: item.word, explanation: item.explanation, example: item.example, articleId },
      });
}

/**
 * useArticleVocabularyPanel
 *
 * Data hook for the vocabulary study panel. Handles:
 *   - One-shot lazy fetch on first mount
 *   - Loading / error / fallback state
 *   - Save / unsave mutation with per-word pending guard
 */
export function useArticleVocabularyPanel(
  articleId: string,
): UseArticleVocabularyPanelResult {
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fallback, setFallback] = useState(false);
  const [items, setItems] = useState<VocabularyItem[]>([]);
  const [pending, setPending] = useState<string | null>(null);
  const hasFetched = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data: VocabularyResponse = await api.call(endpoints.getArticleVocabulary, { params: { id: articleId } });
      setItems(data.items);
      setFallback(data.fallback);
      setLoaded(true);
    } catch (err) {
      setError(clientErrorMessage(err, VOCABULARY_LOAD_ERROR));
    } finally {
      setLoading(false);
    }
  }, [articleId]);

  useEffect(() => {
    if (hasFetched.current) return;
    hasFetched.current = true;
    void load();
  }, [load]);

  const toggleSaved = useCallback(
    (item: VocabularyItem) => {
      if (pending) return;
      setPending(item.word);
      setError(null);
      void toggleSavedWord(item, articleId)
        .then(() => {
          setItems((prev) =>
            prev.map((it) =>
              it.word === item.word ? { ...it, saved: !it.saved } : it,
            ),
          );
        })
        .catch((err: unknown) => {
          setError(clientErrorMessage(err, VOCABULARY_UPDATE_ERROR));
        })
        .finally(() => {
          setPending(null);
        });
    },
    [articleId, pending],
  );

  return {
    loading,
    loaded,
    error,
    fallback,
    items,
    pending,
    toggleSaved,
    retry: load,
  };
}
