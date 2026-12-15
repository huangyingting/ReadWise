import { FlatList, View } from "react-native";
import { Stack as RouterStack, router, useLocalSearchParams } from "expo-router";
import { useDeleteList, useReadingList } from "@/api/collections";
import { ArticleCard } from "@/ui/ArticleCard";
import { Button, EmptyState, ErrorState, LoadingState, Screen, errorMessage } from "@/ui/primitives";
import { space, useTheme } from "@/ui/theme";

export { ErrorBoundary } from "@/ui/RecoveryScreen";

export default function ReadingListScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { palette } = useTheme();
  const list = useReadingList(id);
  const remove = useDeleteList();
  const title = list.data?.list.name ?? "List";

  if (list.isPending) return <Screen edges={[]}><RouterStack.Screen options={{ title }} /><LoadingState /></Screen>;
  if (list.isError) {
    return (
      <Screen edges={[]}>
        <RouterStack.Screen options={{ title }} />
        <ErrorState message={errorMessage(list.error, "Could not open this list.")} onRetry={() => void list.refetch()} />
      </Screen>
    );
  }
  return (
    <View style={{ flex: 1, backgroundColor: palette.bg }}>
      <RouterStack.Screen options={{ title }} />
      <FlatList
        data={list.data.articles}
        keyExtractor={(article) => article.id}
        renderItem={({ item }) => <ArticleCard article={item} />}
        ItemSeparatorComponent={() => <View style={{ height: space[3] }} />}
        contentContainerStyle={{ padding: space[5], gap: space[4] }}
        ListEmptyComponent={<EmptyState title="This list is empty" description="Add articles from the reader's tools." />}
        ListFooterComponent={
          list.data.list.isDefault ? undefined : (
            <Button
              label="Delete list"
              variant="danger"
              loading={remove.isPending}
              onPress={() => remove.mutate(id, { onSuccess: () => router.back() })}
            />
          )
        }
      />
    </View>
  );
}
