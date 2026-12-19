import { router } from "expo-router";
import type { ReadingList } from "@readwise/contracts";
import { AppText, Badge, Card, Inline } from "./primitives";
import { count } from "@/lib/count";

export function ReadingListRow({ list }: { list: ReadingList }) {
  return (
    <Card
      onPress={() => router.push({ pathname: "/lists/[id]", params: { id: list.id } })}
      accessibilityLabel={`${list.name}, ${count(list.count, "article")}`}
    >
      <Inline>
        <AppText variant="heading">{list.name}</AppText>
        {list.isDefault ? <Badge label="Saved" tone="primary" /> : null}
      </Inline>
      <AppText variant="caption" muted>
        {count(list.count, "article")}
      </AppText>
    </Card>
  );
}
