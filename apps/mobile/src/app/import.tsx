import { useState } from "react";
import { Stack as RouterStack, router } from "expo-router";
import { useImportArticle } from "@/api/queries";
import { AppText, Button, Screen, TextField, errorMessage } from "@/ui/primitives";

export { ErrorBoundary } from "@/ui/RecoveryScreen";

/** Adds an article from a web address to the reader's personal library. */
export default function ImportScreen() {
  const [url, setUrl] = useState("");
  const importArticle = useImportArticle();
  const trimmed = url.trim();
  const valid = /^https?:\/\/\S+$/i.test(trimmed);

  return (
    <Screen edges={["bottom"]}>
      <RouterStack.Screen options={{ title: "Import an article" }} />
      <AppText muted>Paste a link to an article. ReadWise saves a clean copy to your library to read at your level.</AppText>
      <TextField
        label="Article link"
        value={url}
        onChangeText={setUrl}
        placeholder="https://"
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        maxLength={2000}
        error={importArticle.isError ? errorMessage(importArticle.error, "Could not import that page.") : null}
      />
      <Button
        label="Import"
        disabled={!valid}
        loading={importArticle.isPending}
        onPress={() =>
          importArticle.mutate(trimmed, {
            onSuccess: ({ id }) => router.replace({ pathname: "/article/[id]", params: { id } }),
          })
        }
      />
    </Screen>
  );
}
