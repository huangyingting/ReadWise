import { useState } from "react";
import { FlatList, KeyboardAvoidingView, Platform, View } from "react-native";
import { Stack as RouterStack, useLocalSearchParams } from "expo-router";
import { useAskTutor, useClearTutor, useTutorConversation } from "@/api/reader-tools";
import { AppText, Button, Card, EmptyState, ErrorState, LoadingState, Stack, TextField, errorMessage } from "@/ui/primitives";
import { space, useTheme } from "@/ui/theme";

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
    ask.mutate(text, { onSuccess: () => setQuestion("") });
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: palette.bg }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={96}
    >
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
    </KeyboardAvoidingView>
  );
}
