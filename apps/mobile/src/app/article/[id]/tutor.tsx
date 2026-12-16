import { useState } from "react";
import { FlatList, View } from "react-native";
import { Stack as RouterStack, useLocalSearchParams } from "expo-router";
import { useAskTutor, useClearTutor, useTutorConversation } from "@/api/reader-tools";
import { AppText, Button, Card, EmptyState, ErrorState, KeyboardAware, LoadingState, Stack, TextField, errorMessage } from "@/ui/primitives";
import { space, useTheme } from "@/ui/theme";

export { ErrorBoundary } from "@/ui/RecoveryScreen";

export default function TutorScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { palette } = useTheme();
  const conversation = useTutorConversation(id);
  const ask = useAskTutor(id);
  const clear = useClearTutor(id);
  const [question, setQuestion] = useState("");
  const messages = conversation.data?.messages ?? [];

  function send() {
    const text = question.trim();
    if (!text) return;
    // Without the AI provider the server answers with an explanation and saves nothing: keep the question.
    ask.mutate(text, { onSuccess: (answer) => !answer.fallback && setQuestion("") });
  }

  return (
    <KeyboardAware>
      <View style={{ flex: 1 }}>
        <RouterStack.Screen options={{ title: "Tutor" }} />
        {conversation.isPending ? (
          <LoadingState label="Loading conversation" />
        ) : conversation.isError ? (
          <ErrorState message={errorMessage(conversation.error, "Could not load the tutor.")} onRetry={() => void conversation.refetch()} />
        ) : (
          <FlatList
            data={messages}
            keyExtractor={(message) => message.id}
            contentContainerStyle={{ padding: space[4], gap: space[3] }}
            ListEmptyComponent={
              <EmptyState title="Ask about this article" description="The tutor answers from the article's text." />
            }
            renderItem={({ item }) => (
              <View style={{ alignSelf: item.role === "user" ? "flex-end" : "flex-start", maxWidth: "88%" }}>
                <Card>
                  <AppText variant="caption" muted>
                    {item.role === "user" ? "You" : "Tutor"}
                  </AppText>
                  <AppText>{item.content}</AppText>
                </Card>
              </View>
            )}
          />
        )}
        <Stack gap={2} style={{ padding: space[4], borderTopWidth: 1, borderColor: palette.border, backgroundColor: palette.surface }}>
          {ask.isError ? <AppText tone="danger">{errorMessage(ask.error, "The tutor could not answer.")}</AppText> : null}
          {ask.data?.fallback ? (
            <AppText variant="caption" muted>
              {ask.data.answer}
            </AppText>
          ) : null}
          <TextField
            label="Your question"
            value={question}
            onChangeText={setQuestion}
            maxLength={1000}
            multiline
            returnKeyType="send"
            onSubmitEditing={send}
          />
          <Button label="Ask" loading={ask.isPending} disabled={!question.trim()} onPress={send} />
          {messages.length > 0 ? (
            <Button label="Clear conversation" variant="ghost" loading={clear.isPending} onPress={() => clear.mutate()} />
          ) : null}
        </Stack>
      </View>
    </KeyboardAware>
  );
}
