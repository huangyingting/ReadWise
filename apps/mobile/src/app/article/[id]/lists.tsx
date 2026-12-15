import { useState } from "react";
import { Pressable, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Stack as RouterStack, useLocalSearchParams } from "expo-router";
import { useArticleLists, useCreateList, useToggleListItem } from "@/api/collections";
import { AppText, Button, ErrorState, LoadingState, Screen, Stack, TextField, errorMessage } from "@/ui/primitives";
import { radius, space, useTheme } from "@/ui/theme";

export { ErrorBoundary } from "@/ui/RecoveryScreen";

export default function ArticleListsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { palette } = useTheme();
  const membership = useArticleLists(id);
  const toggle = useToggleListItem(id);
  const create = useCreateList();
  const [name, setName] = useState("");

  const header = <RouterStack.Screen options={{ title: "Add to a list" }} />;
  if (membership.isPending) return <Screen edges={[]}>{header}<LoadingState /></Screen>;
  if (membership.isError) {
    return (
      <Screen edges={[]}>
        {header}
        <ErrorState message={errorMessage(membership.error, "Could not load your lists.")} onRetry={() => void membership.refetch()} />
      </Screen>
    );
  }

  return (
    <Screen edges={["bottom"]}>
      {header}
      <Stack gap={2}>
        {membership.data.lists.map((list) => {
          const checked = list.hasArticle;
          return (
            <Pressable
              key={list.id}
              accessibilityRole="checkbox"
              accessibilityLabel={list.name}
              accessibilityState={{ checked, disabled: toggle.isPending }}
              disabled={toggle.isPending}
              onPress={() => toggle.mutate({ listId: list.id, member: !checked })}
              style={[styles.row, { borderColor: palette.border, backgroundColor: palette.surface }]}
            >
              <Ionicons name={checked ? "checkbox" : "square-outline"} size={22} color={palette.primaryText} />
              <AppText>{list.name}</AppText>
            </Pressable>
          );
        })}
      </Stack>
      {toggle.isError ? <AppText tone="danger">{errorMessage(toggle.error, "Could not update the list.")}</AppText> : null}
      <Stack gap={2}>
        <TextField label="New list" value={name} onChangeText={setName} maxLength={200} placeholder="e.g. Science reads" />
        <Button
          label="Create list"
          variant="secondary"
          disabled={!name.trim()}
          loading={create.isPending}
          onPress={() =>
            create.mutate(name.trim(), {
              onSuccess: ({ list }) => {
                setName("");
                toggle.mutate({ listId: list.id, member: true });
              },
            })
          }
        />
      </Stack>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: space[3], minHeight: 52, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space[3] },
});
