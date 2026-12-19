import { memo, useEffect, useState } from "react";
import { Stack as RouterStack, useLocalSearchParams } from "expo-router";
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { useNarration } from "@/api/reader-tools";
import { secureTokenStore } from "@/auth/token-store";
import { API_BASE_URL } from "@/config";
import { AppText, Button, Card, EmptyState, ErrorState, Inline, LoadingState, Screen, Stack, errorMessage } from "@/ui/primitives";

export { ErrorBoundary } from "@/ui/RecoveryScreen";

const RATES = [0.75, 1, 1.25] as const;
/** The clock shows whole seconds, so one status update a second is enough (the default is two). */
const STATUS_UPDATE_MS = 1_000;

/**
 * The narration text, which can be a whole article. Memoised so the player's
 * once-a-second status updates do not re-render and re-layout it.
 */
const NarrationText = memo(function NarrationText({ text }: { text: string }) {
  return <AppText>{text}</AppText>;
});

function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** The device token, read once from the keychain for the authenticated audio request. */
function useDeviceToken(): string | null | undefined {
  const [token, setToken] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let active = true;
    void secureTokenStore.get().then((value) => active && setToken(value));
    return () => {
      active = false;
    };
  }, []);
  return token;
}

function Player({ uri, token, text }: { uri: string; token: string; text: string }) {
  const player = useAudioPlayer({ uri, headers: { Authorization: `Bearer ${token}` } }, { updateInterval: STATUS_UPDATE_MS });
  const status = useAudioPlayerStatus(player);
  const [rate, setRate] = useState<(typeof RATES)[number]>(1);

  return (
    <Stack gap={4}>
      <Card>
        <AppText variant="heading">{status.playing ? "Playing" : status.isLoaded ? "Ready" : "Loading audio…"}</AppText>
        <AppText muted>
          {clock(status.currentTime)} / {clock(status.duration)}
        </AppText>
        <Inline>
          <Button
            label={status.playing ? "Pause" : "Play"}
            disabled={!status.isLoaded}
            onPress={() => (status.playing ? player.pause() : player.play())}
          />
          <Button
            label="Back 10s"
            variant="secondary"
            disabled={!status.isLoaded}
            onPress={() => void player.seekTo(Math.max(0, status.currentTime - 10))}
          />
        </Inline>
        <Inline>
          {RATES.map((value) => (
            <Button
              key={value}
              label={`${value}×`}
              variant={rate === value ? "primary" : "ghost"}
              accessibilityLabel={`Speed ${value}`}
              onPress={() => {
                setRate(value);
                player.setPlaybackRate(value);
              }}
            />
          ))}
        </Inline>
      </Card>
      <NarrationText text={text} />
    </Stack>
  );
}

export default function ListenScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const narration = useNarration(id, true);
  const token = useDeviceToken();
  const header = <RouterStack.Screen options={{ title: "Listen" }} />;

  if (narration.isPending || token === undefined) return <Screen edges={[]}>{header}<LoadingState label="Preparing narration" /></Screen>;
  if (narration.isError) {
    return (
      <Screen edges={[]}>
        {header}
        <ErrorState message={errorMessage(narration.error, "Could not prepare narration.")} onRetry={() => void narration.refetch()} />
      </Screen>
    );
  }
  const { audioUrl, plainText } = narration.data;
  if (!audioUrl || !token) {
    return (
      <Screen edges={["bottom"]}>
        {header}
        <EmptyState title="Narration unavailable" description="Listening is not available for this article right now." />
        <AppText>{plainText}</AppText>
      </Screen>
    );
  }
  return (
    <Screen edges={["bottom"]}>
      {header}
      <Player uri={`${API_BASE_URL}${audioUrl}`} token={token} text={plainText} />
    </Screen>
  );
}
