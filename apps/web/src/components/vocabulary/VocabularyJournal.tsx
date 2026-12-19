"use client";

import { endpoints } from "@readwise/contracts";
import { api } from "@/lib/api/web-client";
import { useState, useCallback, useMemo, useRef, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { BookOpen } from "lucide-react";
import {
  Button,
  Field,
  Input,
  PanelError,
  Select,
  EmptyState,
  TableSurface,
  Toolbar,
  Tooltip,
} from "@/components/ui";
import { WordTableRow } from "@/components/vocabulary/WordTableRow";
import { JournalPagination } from "@/components/vocabulary/JournalPagination";
import { clientErrorMessage } from "@/lib/api/client-fetch";
import { useFilteredFetch } from "@/hooks/useFilteredFetch";

export type WordEntry = {
  id: string;
  word: string;
  explanation: string | null;
  example: string | null;
  contextSentence: string | null;
  articleId: string | null;
  createdAt: string;
  dueAt: string | null;
};

export type JournalData = {
  words: WordEntry[];
  articles: Record<string, string>;
  total: number;
  page: number;
  totalPages: number;
  pageSize: number;
};

type ReviewFilter = "all" | "due" | "new";

type FetchWordsOptions = {
  q?: string;
  articleId?: string;
  filter?: ReviewFilter;
  page?: number;
};

interface Props {
  initial: JournalData;
  initialQuery: string;
  initialArticleId: string;
  initialFilter: ReviewFilter;
}

const REVIEW_FILTERS = ["all", "due", "new"] as const;

const FILTER_LABELS: Record<ReviewFilter, string> = {
  all: "All",
  due: "Due for review",
  new: "Never reviewed",
};

function buildWordsQueryString(currentParams: string, opts: FetchWordsOptions): string {
  const params = new URLSearchParams(currentParams);

  if (opts.q !== undefined) {
    params.set("q", opts.q);
    params.delete("page");
  }
  if (opts.articleId !== undefined) {
    if (opts.articleId) {
      params.set("articleId", opts.articleId);
    } else {
      params.delete("articleId");
    }
    params.delete("page");
  }
  if (opts.filter !== undefined) {
    params.set("filter", opts.filter);
    params.delete("page");
  }
  if (opts.page !== undefined) {
    params.set("page", String(opts.page));
  }

  return params.toString();
}

function toggleWordSelection(selected: Set<string>, word: string): Set<string> {
  const next = new Set(selected);
  if (next.has(word)) next.delete(word);
  else next.add(word);
  return next;
}

function visibleWordSelection(words: WordEntry[]): Set<string> {
  return new Set(words.map((word) => word.word));
}

function wordCountLabel(total: number): string {
  return `${total} ${total === 1 ? "word" : "words"}`;
}

function emptyStateCopy(hasNoSavedWords: boolean) {
  return hasNoSavedWords
    ? {
        title: "No saved words yet",
        description: "Start reading and save vocabulary to build your list.",
      }
    : {
        title: "No words match your search",
        description: "Try a different word or definition — or clear your filters.",
      };
}

export default function VocabularyJournal({
  initial,
  initialQuery,
  initialArticleId,
  initialFilter,
}: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  const [data, setData] = useState<JournalData>(initial);
  const [query, setQuery] = useState(initialQuery);
  const [articleId, setArticleId] = useState(initialArticleId);
  const [filter, setFilter] = useState<ReviewFilter>(initialFilter);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkPending, setBulkPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const lastWordsQueryRef = useRef(searchParams.toString());

  // Debounce + abort + stale-response guarding is delegated to useFilteredFetch.
  const { run } = useFilteredFetch<JournalData>(300);

  const fetchWordsQuery = useCallback(
    (queryString: string, debounce = false) => {
      lastWordsQueryRef.current = queryString;

      run({
        immediate: !debounce,
        fetcher: async (signal) => {
          startTransition(() => {
            router.replace(`/study/words?${queryString}`, { scroll: false });
          });
          const query = Object.fromEntries(new URLSearchParams(queryString));
          const journal: JournalData = await api.call(endpoints.getWordJournal, { query }, { signal });
          return journal;
        },
        onResult: (json) => {
          setData(json);
          setSelected(new Set());
          setFetchError(null);
        },
        onError: () => {
          setFetchError("Couldn’t refresh saved words. Showing the last loaded results.");
        },
      });
    },
    [router, run],
  );

  const fetchWords = useCallback(
    (
      opts: FetchWordsOptions,
      debounce = false,
    ) => {
      fetchWordsQuery(buildWordsQueryString(searchParams.toString(), opts), debounce);
    },
    [fetchWordsQuery, searchParams],
  );

  const retryFetchWords = useCallback(() => {
    fetchWordsQuery(lastWordsQueryRef.current);
  }, [fetchWordsQuery]);

  const handleSearch = useCallback(
    (value: string) => {
      setQuery(value);
      void fetchWords({ q: value }, true);
    },
    [fetchWords],
  );

  const handleFilterChange = useCallback(
    (value: ReviewFilter) => {
      setFilter(value);
      void fetchWords({ filter: value });
    },
    [fetchWords],
  );

  const handleArticleFilter = useCallback(
    (value: string) => {
      setArticleId(value);
      void fetchWords({ articleId: value });
    },
    [fetchWords],
  );

  const handlePageChange = useCallback(
    (page: number) => {
      void fetchWords({ page });
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [fetchWords],
  );

  const toggleSelect = useCallback((word: string) => {
    setSelected((prev) => toggleWordSelection(prev, word));
  }, []);

  const toggleSelectAll = useCallback(() => {
    if (selected.size === data.words.length) {
      setSelected(new Set());
    } else {
      setSelected(visibleWordSelection(data.words));
    }
  }, [data.words, selected.size]);

  const handleBulkRemove = useCallback(async () => {
    if (selected.size === 0) return;
    setBulkPending(true);
    setError(null);
    try {
      await api.call(endpoints.removeWords, { body: { words: Array.from(selected) } });
      // Re-fetch current page (may shrink)
      fetchWords({});
    } catch (err) {
      setError(clientErrorMessage(err, "Could not remove words"));
    } finally {
      setBulkPending(false);
    }
  }, [fetchWords, selected]);

  // Build list of articles that have saved words (for filter dropdown)
  const articleOptions = useMemo(() => Object.entries(data.articles), [data.articles]);
  const hasWords = data.words.length > 0;
  const allVisibleSelected = hasWords && selected.size === data.words.length;
  const hasNoSavedWords = data.total === 0 && !query && !articleId;
  const emptyCopy = emptyStateCopy(hasNoSavedWords);

  return (
    <div className="flex flex-col gap-[var(--space-5)]">
      {/* Search + filters */}
      <div className="flex flex-wrap gap-[var(--space-3)] items-end">
        <div className="flex-[1_1_240px] min-w-[200px]">
          <Field label="Search">
            <Input
              id="word-search"
              type="search"
              placeholder="Search by word or definition…"
              value={query}
              onChange={(e) => handleSearch(e.target.value)}
              aria-label="Search saved words"
            />
          </Field>
        </div>

        <div className="flex-[0_1_200px] min-w-[150px]">
          <Field label="Review filter">
            <Select
              id="srs-filter"
              value={filter}
              onChange={(e) => handleFilterChange(e.target.value as ReviewFilter)}
              aria-label="Filter by review status"
            >
              {REVIEW_FILTERS.map((f) => (
                <option key={f} value={f}>{FILTER_LABELS[f]}</option>
              ))}
            </Select>
          </Field>
        </div>

        {articleOptions.length > 0 && (
          <div className="flex-[0_1_220px] min-w-[160px]">
            <Field label="Article source">
              <Select
                id="article-filter"
                value={articleId}
                onChange={(e) => handleArticleFilter(e.target.value)}
                aria-label="Filter by article source"
              >
                <option value="">All articles</option>
                {articleOptions.map(([id, title]) => (
                  <option key={id} value={id}>{title}</option>
                ))}
              </Select>
            </Field>
          </div>
        )}
      </div>

      {/* Toolbar */}
      <Toolbar justify="start">
        <p className="text-[length:var(--text-sm)] text-text-muted m-0" aria-live="polite">
          {isPending ? "Loading…" : wordCountLabel(data.total)}
        </p>

        {hasWords && (
          <>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={toggleSelectAll}
              aria-pressed={allVisibleSelected}
            >
              {allVisibleSelected
                ? "Deselect all"
                : `Select all (${data.words.length})`}
            </Button>

            {selected.size > 0 && (
              <Button
                type="button"
                variant="danger"
                size="sm"
                onClick={() => void handleBulkRemove()}
                disabled={bulkPending}
              >
                {bulkPending ? "Removing…" : `Remove selected (${selected.size})`}
              </Button>
            )}
          </>
        )}
      </Toolbar>

      {error ? <PanelError message={error} /> : null}
      {fetchError ? (
        <div className="flex flex-col gap-[var(--space-2)] rounded-[var(--radius-md)] bg-bg-subtle p-[var(--space-3)]">
          <PanelError message={fetchError} />
          <p className="m-0 text-[length:var(--text-xs)] text-text-muted">
            The table below may be stale until retry succeeds.
          </p>
          <div>
            <Button type="button" variant="secondary" size="sm" onClick={retryFetchWords}>
              Retry
            </Button>
          </div>
        </div>
      ) : null}

      {/* Words table */}
      {!hasWords ? (
        <EmptyState
          icon={BookOpen}
          title={emptyCopy.title}
          description={emptyCopy.description}
        />
      ) : (
        <TableSurface>
          <table className="admin-table w-full table-auto">
            <thead>
              <tr>
                <th className="w-[var(--space-10)]">
                  <span className="sr-only">Select</span>
                </th>
                <th>Word</th>
                <th>Definition</th>
                <th>Article</th>
                <th>Saved</th>
                <th>
                  <Tooltip content="Review due date based on spaced repetition — words you review just before you forget them stick best.">
                    <span>Review due</span>
                  </Tooltip>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.words.map((word) => (
                <WordTableRow
                  key={word.id}
                  word={word}
                  articles={data.articles}
                  selected={selected.has(word.word)}
                  onToggle={() => toggleSelect(word.word)}
                />
              ))}
            </tbody>
          </table>
        </TableSurface>
      )}

      <JournalPagination
        page={data.page}
        totalPages={data.totalPages}
        isPending={isPending}
        onPageChange={handlePageChange}
      />
    </div>
  );
}
