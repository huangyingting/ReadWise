import { memo } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import type { ArticleSummary } from "@readwise/contracts";
import { AppText, Badge, Card, Inline } from "./primitives";
import { space } from "./theme";

function meta(article: ArticleSummary): string {
  return [article.source, article.readingMinutes ? `${article.readingMinutes} min` : null].filter(Boolean).join(" · ");
}

/** Memoised: lists re-render on every keystroke in their search field, and the article objects are stable. */
export const ArticleCard = memo(function ArticleCard({ article }: { article: ArticleSummary }) {
  const progress = article.progress;
  return (
    <Card
      onPress={() => router.push({ pathname: "/article/[id]", params: { id: article.id } })}
      accessibilityLabel={`${article.title}${article.level ? `, level ${article.level}` : ""}`}
    >
      <Inline>
        {article.level ? <Badge label={article.level} tone="primary" /> : null}
        {progress?.completed ? <Badge label="Read" tone="success" /> : null}
        {progress && !progress.completed && progress.percent > 0 ? <Badge label={`${progress.percent}%`} /> : null}
      </Inline>
      <AppText variant="heading" numberOfLines={3}>
        {article.title}
      </AppText>
      {meta(article) ? (
        <AppText variant="caption" muted>
          {meta(article)}
        </AppText>
      ) : null}
      {article.reason ? (
        <View style={{ marginTop: space[1] }}>
          <AppText variant="caption" tone="primary">
            {article.reason}
          </AppText>
        </View>
      ) : null}
    </Card>
  );
});
