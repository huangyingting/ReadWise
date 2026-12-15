import { useEffect, useState, type ReactElement } from "react";
import { router } from "expo-router";
import { FlatList, RefreshControl, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useArticleSearch, useBookmarks, useFeed, useInProgress } from "@/api/queries";
import { useRefreshOnFocus } from "@/lib/use-refresh-on-focus";
import { useReadingLists, useSeries, useSetEnrollment } from "@/api/collections";
import { ArticleCard } from "@/ui/ArticleCard";
import { PagedList } from "@/ui/PagedList";
import { AppText, Button, EmptyState, ErrorState, Inline, LoadingState, Stack, TextField, errorMessage } from "@/ui/primitives";
import { ReadingListRow } from "@/ui/ReadingListRows";
import { SegmentedControl } from "@/ui/SegmentedControl";
import { SeriesCard } from "@/ui/SeriesCard";
import { space, useTheme } from "@/ui/theme";

export { ErrorBoundary } from "@/ui/RecoveryScreen";

type Section = "forYou" | "reading" | "saved" | "lists" | "series";

function useDebounced(value: string, ms = 350): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return debounced;
}

/** A pull-to-refresh list for small, unpaged collections. */
function CollectionList<T extends { id: string }>({
  query,
  items,
  header,
  renderItem,
  emptyTitle,
  emptyDescription,
  errorFallback,
}: {
  query: { isPending: boolean; isError: boolean; error: unknown; isRefetching: boolean; refetch: () => unknown };
  items: T[];
  header: ReactElement;
  renderItem: (item: T) => ReactElement;
  emptyTitle: string;
  emptyDescription: string;
  errorFallback: string;
}) {
  const empty = query.isPending ? (
    <LoadingState />
  ) : query.isError ? (
    <ErrorState message={errorMessage(query.error, errorFallback)} onRetry={() => void query.refetch()} />
  ) : (
    <EmptyState title={emptyTitle} description={emptyDescription} />
  );
  return (
    <FlatList
      data={items}
      keyExtractor={(item) => item.id}
      renderItem={({ item }) => renderItem(item)}
      ListHeaderComponent={header}
      ListEmptyComponent={empty}
      ItemSeparatorComponent={() => <View style={{ height: space[3] }} />}
      contentContainerStyle={{ padding: space[5], gap: space[4] }}
      refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={() => void query.refetch()} />}
    />
  );
}

export default function LibraryScreen() {
  const { palette } = useTheme();
  const [section, setSection] = useState<Section>("forYou");
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim());

  const feed = useFeed(null);
  const saved = useBookmarks();
  const results = useArticleSearch(q);
  const lists = useReadingLists();
  const series = useSeries();
  const enrollment = useSetEnrollment();
  const reading = useInProgress();
  // Progress changes while reading; refresh the list whenever the tab is shown again.
  useRefreshOnFocus(reading.refetch);

  const header = (
    <Stack gap={4}>
      <Inline>
        <View style={{ flex: 1 }}>
          <AppText variant="title">Library</AppText>
        </View>
        <Button label="Import" variant="ghost" accessibilityLabel="Import an article from a link" onPress={() => router.push("/import")} />
      </Inline>
      <TextField
        label="Search articles"
        placeholder="Topic, title, or source"
        value={search}
        onChangeText={setSearch}
        returnKeyType="search"
        autoCorrect={false}
      />
      {q ? null : (
        <SegmentedControl
          label="Library section"
          value={section}
          onChange={setSection}
          options={[
            { value: "forYou", label: "For you" },
            { value: "reading", label: "Reading" },
            { value: "saved", label: "Saved" },
            { value: "lists", label: "Lists" },
            { value: "series", label: "Series" },
          ]}
        />
      )}
    </Stack>
  );

  let content: ReactElement;
  if (!q && section === "reading") {
    content = (
      <CollectionList
        query={reading}
        items={reading.data?.items ?? []}
        header={header}
        renderItem={(article) => <ArticleCard article={article} />}
        emptyTitle="Nothing in progress"
        emptyDescription="Articles you start reading appear here, so you can pick up where you left off."
        errorFallback="Could not load the articles you are reading."
      />
    );
  } else if (!q && section === "lists") {
    content = (
      <CollectionList
        query={lists}
        items={lists.data?.lists ?? []}
        header={header}
        renderItem={(list) => <ReadingListRow list={list} />}
        emptyTitle="No lists yet"
        emptyDescription="Add articles to lists from the reader's tools."
        errorFallback="Could not load your lists."
      />
    );
  } else if (!q && section === "series") {
    content = (
      <CollectionList
        query={series}
        items={series.data?.series ?? []}
        header={header}
        renderItem={(item) => (
          <SeriesCard
            series={item}
            busy={enrollment.isPending && enrollment.variables?.id === item.id}
            onToggle={(enrolled) => enrollment.mutate({ id: item.id, enrolled })}
          />
        )}
        emptyTitle="No series yet"
        emptyDescription="Curated reading series will appear here."
        errorFallback="Could not load series."
      />
    );
  } else {
    const query = q ? results : section === "saved" ? saved : feed;
    content = (
      <PagedList
        query={query}
        header={header}
        renderItem={(article) => <ArticleCard article={article} />}
        emptyTitle={q ? "No matching articles" : section === "saved" ? "Nothing saved yet" : "Nothing new right now"}
        emptyDescription={
          q ? "Try a different search." : section === "saved" ? "Save articles from the reader to find them here." : "Check back soon for new articles at your level."
        }
        errorFallback="Could not load articles."
      />
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: palette.bg }} edges={["top"]}>
      {content}
    </SafeAreaView>
  );
}
