import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState, Pressable, View } from "react-native";
import type { ReadingLevelKey } from "@readwise/contracts";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { Ionicons } from "@expo/vector-icons";
import * as Crypto from "expo-crypto";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useArticle, useLookupWord, useNextArticle, useSaveProgress, useSaveWord, useSetBookmark } from "@/api/queries";
import { useVoteDifficulty } from "@/api/reader-tools";
import { handleReaderNavigation } from "@/reader/navigation";
import { createProgressReporter } from "@/reader/progress";
import { buildReaderDocument } from "@/reader/reader-document";
import { parseReaderMessage } from "@/reader/reader-messages";
import { fontSizeScript } from "@/reader/text-size";
import { useReaderTextSize } from "@/reader/useReaderTextSize";
import { useEndOfArticle } from "@/reader/useEndOfArticle";
import { useReaderHighlights } from "@/reader/useReaderHighlights";
import { ActionSheet } from "@/ui/ActionSheet";
import { EndOfArticlePanel } from "@/ui/EndOfArticlePanel";
import { HighlightSheet } from "@/ui/HighlightSheet";
import { ReadingLevelBar } from "@/ui/ReadingLevelBar";
import { SelectionBar } from "@/ui/SelectionBar";
import { TextSizeSheet } from "@/ui/TextSizeSheet";
import { ErrorState, LoadingState, Screen, errorMessage } from "@/ui/primitives";
import { space, useTheme } from "@/ui/theme";
import { definitionSummary } from "@/reader/definition";
import { WordSheet } from "@/ui/WordSheet";

export { ErrorBoundary } from "@/ui/RecoveryScreen";

export default function ArticleScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { palette, reader } = useTheme();
  // null = the server's default level (an assignment's lock, else the original).
  const [level, setLevel] = useState<ReadingLevelKey | null>(null);
  const article = useArticle(id, level);
  const shownLevel = article.data?.readingLevel.key ?? "original";
  const saveProgress = useSaveProgress(id);
  const setBookmark = useSetBookmark(id);
  const lookup = useLookupWord();
  const saveWord = useSaveWord();
  const [word, setWord] = useState<{ word: string; sentence: string | null } | null>(null);
  const [savedWords, setSavedWords] = useState<Set<string>>(() => new Set());
  const [toolsOpen, setToolsOpen] = useState(false);
  const nonce = useMemo(() => Crypto.randomUUID().replace(/-/g, ""), []);
  const webView = useRef<{ injectJavaScript: (script: string) => void } | null>(null);
  const inject = useCallback((script: string) => webView.current?.injectJavaScript(script), []);
  const highlights = useReaderHighlights(id, shownLevel, inject);
  const textSize = useReaderTextSize();
  const end = useEndOfArticle();
  const voteDifficulty = useVoteDifficulty(id);
  const next = useNextArticle(id, end.visible);
  const [textSizeOpen, setTextSizeOpen] = useState(false);
  // The document is built once at the stored size; later changes resize it in place.
  const initialFontPx = textSize.initialFontPx;

  const mutateProgress = saveProgress.mutate;
  const reporter = useRef<ReturnType<typeof createProgressReporter> | null>(null);
  const initialPercent = article.data?.progress?.percent ?? 0;
  const loaded = article.data !== undefined;
  useEffect(() => {
    if (!loaded) return;
    const current = createProgressReporter({ initialPercent, send: (percent) => mutateProgress(percent) });
    reporter.current = current;
    // Leaving the app may be the last chance: the system can end it in the background.
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "background") current.flush();
    });
    return () => {
      subscription.remove();
      current.flush();
    };
    // The reporter is created once per article load; later progress comes from the WebView.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, mutateProgress]);

  const html = useMemo(() => {
    if (!article.data || initialFontPx === null) return null;
    const { headline, author, source, html: body } = article.data;
    return buildReaderDocument({
      title: headline,
      byline: [author, source].filter(Boolean).join(" · ") || null,
      html: body,
      initialPercent: article.data.progress?.percent ?? 0,
      palette: reader,
      nonce,
      fontSize: initialFontPx,
    });
    // Rebuild only when the article, its level, or the theme changes, not on progress refetches
    // or text-size changes (those are injected).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [article.data?.id, shownLevel, reader, nonce, initialFontPx]);

  const fontPx = textSize.fontPx;
  useEffect(() => {
    // Also resizes back after a round trip to the opening size.
    if (initialFontPx !== null) inject(fontSizeScript(fontPx));
  }, [fontPx, initialFontPx, inject]);

  function onMessage(event: WebViewMessageEvent) {
    const message = parseReaderMessage(event.nativeEvent.data);
    if (!message) return;
    if (message.type === "progress") {
      reporter.current?.report(message.percent);
      end.onProgress(message.percent, message.initial);
      return;
    }
    if (message.type === "selection") {
      highlights.onSelection(message.anchor);
      return;
    }
    if (message.type === "highlight") {
      highlights.openHighlight(message.id);
      return;
    }
    setWord({ word: message.word, sentence: message.sentence });
    lookup.mutate(message.word);
  }

  const bookmarked = setBookmark.isPending ? setBookmark.variables : article.data?.bookmarked;
  const header = (
    <Stack.Screen
      options={{
        title: "",
        headerRight: article.data
          ? () => (
              <View style={{ flexDirection: "row", gap: space[4] }}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={bookmarked ? "Remove from saved" : "Save article"}
                  accessibilityState={{ selected: Boolean(bookmarked) }}
                  hitSlop={12}
                  onPress={() => setBookmark.mutate(!bookmarked)}
                >
                  <Ionicons name={bookmarked ? "bookmark" : "bookmark-outline"} size={22} color={palette.primaryText} />
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel="Text size" hitSlop={12} onPress={() => setTextSizeOpen(true)}>
                  <Ionicons name="text-outline" size={22} color={palette.primaryText} />
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel="Reading tools" hitSlop={12} onPress={() => setToolsOpen(true)}>
                  <Ionicons name="ellipsis-horizontal-circle-outline" size={24} color={palette.primaryText} />
                </Pressable>
              </View>
            )
          : undefined,
      }}
    />
  );

  if (article.isPending) {
    return (
      <Screen edges={[]}>
        {header}
        <LoadingState label="Loading article" />
      </Screen>
    );
  }
  if (article.isError || !html) {
    return (
      <Screen edges={[]}>
        {header}
        <ErrorState message={errorMessage(article.error, "Could not open this article.")} onRetry={() => void article.refetch()} />
      </Screen>
    );
  }

  const key = word?.word.toLowerCase() ?? "";
  return (
    <>
      {header}
      {article.data ? <ReadingLevelBar readingLevel={article.data.readingLevel} onChange={setLevel} /> : null}
      <WebView
        ref={(view) => {
          webView.current = view;
        }}
        source={{ html }}
        onMessage={onMessage}
        onLoadEnd={highlights.onLoaded}
        onShouldStartLoadWithRequest={handleReaderNavigation}
        style={{ backgroundColor: reader.background }}
        allowsInlineMediaPlayback
        // Android: the app sizes the text from the system font scale itself.
        textZoom={100}
        // Android: no stretch at the ends (about 12 frames per drag there); the
        // title and the end-of-article panel already mark them.
        overScrollMode="never"
        setSupportMultipleWindows={false}
      />
      <ActionSheet
        title="Reading tools"
        visible={toolsOpen}
        onClose={() => setToolsOpen(false)}
        actions={[
          { key: "quiz", label: "Check understanding", icon: "help-circle-outline", onPress: () => router.push({ pathname: "/article/[id]/quiz", params: { id } }) },
          { key: "listen", label: "Listen", icon: "headset-outline", onPress: () => router.push({ pathname: "/article/[id]/listen", params: { id } }) },
          { key: "vocabulary", label: "Key words", icon: "text-outline", onPress: () => router.push({ pathname: "/article/[id]/vocabulary", params: { id } }) },
          { key: "translate", label: "Translate", icon: "language-outline", onPress: () => router.push({ pathname: "/article/[id]/translation", params: { id } }) },
          { key: "tutor", label: "Ask the tutor", icon: "chatbubbles-outline", onPress: () => router.push({ pathname: "/article/[id]/tutor", params: { id } }) },
          { key: "lists", label: "Add to a list", icon: "list-outline", onPress: () => router.push({ pathname: "/article/[id]/lists", params: { id } }) },
          { key: "report", label: "Report a problem", icon: "flag-outline", onPress: () => router.push({ pathname: "/article/[id]/report", params: { id } }) },
        ]}
      />
      {highlights.selection && !highlights.open ? (
        <SelectionBar saving={highlights.creating} error={highlights.createError} onHighlight={highlights.highlightSelection} />
      ) : null}
      {end.visible && !highlights.selection && !highlights.open ? (
        <EndOfArticlePanel
          vote={voteDifficulty.variables ?? null}
          voting={voteDifficulty.isPending}
          voteError={voteDifficulty.isError ? errorMessage(voteDifficulty.error, "Could not save your rating.") : null}
          onVote={(vote) => voteDifficulty.mutate(vote)}
          onCheckUnderstanding={() => router.push({ pathname: "/article/[id]/quiz", params: { id } })}
          next={next}
          onNext={(article) => router.push({ pathname: "/article/[id]", params: { id: article.id } })}
          onClose={end.dismiss}
        />
      ) : null}
      <HighlightSheet
        highlight={highlights.open}
        busy={highlights.busy}
        error={highlights.sheetError}
        card={highlights.card}
        onColor={highlights.setColor}
        onSaveNote={highlights.saveNote}
        onAddCard={highlights.addCard}
        onDelete={highlights.deleteOpen}
        onClose={highlights.close}
      />
      <TextSizeSheet visible={textSizeOpen} size={textSize.size} onChange={textSize.choose} onClose={() => setTextSizeOpen(false)} />
      <WordSheet
        word={word?.word ?? null}
        entry={lookup.data}
        loading={lookup.isPending}
        error={lookup.isError}
        saved={savedWords.has(key)}
        saving={saveWord.isPending}
        onRetry={() => word && lookup.mutate(word.word)}
        onClose={() => setWord(null)}
        onSave={() => {
          if (!word) return;
          saveWord.mutate(
            {
              word: word.word,
              ...definitionSummary(lookup.data),
              contextSentence: word.sentence ?? undefined,
              articleId: id,
            },
            { onSuccess: () => setSavedWords((prev) => new Set(prev).add(key)) },
          );
        }}
      />
    </>
  );
}
