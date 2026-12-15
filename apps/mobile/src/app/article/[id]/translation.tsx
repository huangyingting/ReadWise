import { useMemo, useState } from "react";
import { View } from "react-native";
import { WebView } from "react-native-webview";
import * as Crypto from "expo-crypto";
import { Stack as RouterStack, useLocalSearchParams } from "expo-router";
import { TRANSLATION_LANGUAGES } from "@readwise/contracts";
import { useArticle } from "@/api/queries";
import { useTranslation } from "@/api/reader-tools";
import { handleReaderNavigation } from "@/reader/navigation";
import { buildReaderDocument, plainTextToHtml } from "@/reader/reader-document";
import { useReaderTextSize } from "@/reader/useReaderTextSize";
import { AppText, Button, ErrorState, Inline, LoadingState, Stack, errorMessage } from "@/ui/primitives";
import { space, useTheme } from "@/ui/theme";

export { ErrorBoundary } from "@/ui/RecoveryScreen";

export default function TranslationScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { palette, reader } = useTheme();
  const [lang, setLang] = useState<string | null>(null);
  const article = useArticle(id);
  const translation = useTranslation(id, lang);
  const nonce = useMemo(() => Crypto.randomUUID().replace(/-/g, ""), []);
  // The translation uses the reader's text size (it is chosen in the reader).
  const { initialFontPx } = useReaderTextSize();

  const html = useMemo(() => {
    if (!translation.data || !article.data || initialFontPx === null) return null;
    return buildReaderDocument({
      title: article.data.title,
      byline: translation.data.languageLabel,
      html: plainTextToHtml(translation.data.content),
      initialPercent: 0,
      palette: reader,
      nonce,
      interactive: false,
      fontSize: initialFontPx,
    });
  }, [translation.data, article.data, reader, nonce, initialFontPx]);

  return (
    <View style={{ flex: 1, backgroundColor: palette.bg }}>
      <RouterStack.Screen options={{ title: "Translate" }} />
      <Stack gap={2} style={{ padding: space[4] }}>
        <AppText variant="label" muted>
          Translate into
        </AppText>
        <Inline>
          {TRANSLATION_LANGUAGES.map((language) => (
            <Button
              key={language.code}
              label={language.label}
              variant={lang === language.code ? "primary" : "secondary"}
              accessibilityLabel={`Translate into ${language.label}`}
              onPress={() => setLang(language.code)}
            />
          ))}
        </Inline>
        {translation.data?.fallback ? (
          <AppText variant="caption" muted>
            Translation is unavailable right now; showing the original text.
          </AppText>
        ) : null}
      </Stack>
      {lang === null ? null : translation.isPending ? (
        <LoadingState label="Translating" />
      ) : translation.isError ? (
        <ErrorState message={errorMessage(translation.error, "Could not translate this article.")} onRetry={() => void translation.refetch()} />
      ) : html ? (
        <WebView
          source={{ html }}
          onShouldStartLoadWithRequest={handleReaderNavigation}
          style={{ flex: 1, backgroundColor: reader.background }}
          setSupportMultipleWindows={false}
          textZoom={100}
        />
      ) : null}
    </View>
  );
}
