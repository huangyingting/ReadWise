import type { ReactElement } from "react";
import { FlatList, RefreshControl, View } from "react-native";
import { useQueryClient, type InfiniteData, type QueryKey, type UseInfiniteQueryResult } from "@tanstack/react-query";
import { refreshFromTop } from "@/api/refresh";
import { EmptyState, ErrorState, LoadingState, errorMessage } from "./primitives";
import { space } from "./theme";

type Page<T> = { items: T[] };

/**
 * The gap between list rows. A module-level component, so lists keep one
 * separator type across renders instead of remounting every separator.
 */
export function ListSeparator() {
  return <View style={separatorStyle} />;
}
const separatorStyle = { height: space[3] };

/** A FlatList over a cursor-paged infinite query with loading, empty, and error states. */
export function PagedList<T extends { id: string }>({
  query,
  queryKey,
  renderItem,
  header,
  emptyTitle,
  emptyDescription,
  errorFallback,
}: {
  query: UseInfiniteQueryResult<InfiniteData<Page<T>>>;
  /** The query's key, so pull to refresh can start again from the first page. */
  queryKey: QueryKey;
  renderItem: (item: T) => ReactElement;
  header?: ReactElement;
  emptyTitle: string;
  emptyDescription?: string;
  errorFallback: string;
}) {
  const queryClient = useQueryClient();
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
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
      ListFooterComponent={query.isFetchingNextPage ? <LoadingState label="Loading more" /> : undefined}
      ItemSeparatorComponent={ListSeparator}
      contentContainerStyle={{ padding: space[5], gap: space[4] }}
      onEndReachedThreshold={0.5}
      onEndReached={() => {
        if (query.hasNextPage && !query.isFetchingNextPage) void query.fetchNextPage();
      }}
      refreshControl={
        <RefreshControl refreshing={query.isRefetching && !query.isFetchingNextPage} onRefresh={() => void refreshFromTop(queryClient, queryKey)} />
      }
      keyboardShouldPersistTaps="handled"
    />
  );
}
