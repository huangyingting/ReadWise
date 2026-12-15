import { useCallback } from "react";
import { RefreshControl, ScrollView } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import type { Today } from "@readwise/contracts";
import { useMyAssignments } from "@/api/account";
import { queryKeys, useInProgress, useStats, useToday } from "@/api/queries";
import { ArticleCard } from "@/ui/ArticleCard";
import { AppText, Badge, Button, Card, EmptyState, ErrorState, Inline, KeyboardAware, LoadingState, Stack, errorMessage } from "@/ui/primitives";
import { space, useTheme } from "@/ui/theme";
import { TodayReflection } from "@/ui/TodayReflection";
import { count } from "@/lib/count";
import { useRefreshOnFocus } from "@/lib/use-refresh-on-focus";

export { ErrorBoundary } from "@/ui/RecoveryScreen";

const STEP_LABELS = { reading: "Read an article", comprehension: "Check your understanding", wordReview: "Review words" } as const;

function StepRow({ label, state }: { label: string; state: "available" | "complete" | "unavailable" }) {
  return (
    <Inline>
      <Badge label={state === "complete" ? "Done" : state === "available" ? "To do" : "Later"} tone={state === "complete" ? "success" : "neutral"} />
      <AppText muted={state === "unavailable"}>{label}</AppText>
    </Inline>
  );
}

/** How many in-progress articles Today lists (the Library's Reading section has the rest). */
const CONTINUE_READING_MAX = 3;

function TodayPlan({ today }: { today: Today }) {
  const primary = today.primaryArticle;
  const reading = useInProgress();
  const continueReading = (reading.data?.items ?? []).filter((article) => article.id !== primary?.id).slice(0, CONTINUE_READING_MAX);
  return (
    <Stack gap={4}>
      <Card>
        <AppText variant="heading">{today.status === "completed" ? today.completionMessage : today.heading}</AppText>
        <AppText variant="caption" muted>
          {today.completedSteps} of {today.totalSteps} steps done
        </AppText>
        <Stack gap={2}>
          {(Object.keys(STEP_LABELS) as (keyof typeof STEP_LABELS)[]).map((step) => (
            <StepRow key={step} label={STEP_LABELS[step]} state={today.steps[step].state} />
          ))}
        </Stack>
      </Card>
      {primary ? (
        <Stack gap={2}>
          <AppText variant="label" muted>
            Today&apos;s article
          </AppText>
          <ArticleCard article={primary} />
        </Stack>
      ) : (
        <Button label="Browse the library" variant="secondary" onPress={() => router.navigate("/library")} />
      )}
      {primary && today.status !== "skipped" && today.steps.reading.state === "complete" ? (
        <TodayReflection articleId={primary.id} />
      ) : null}
      {today.steps.wordReview.state === "available" ? (
        <Button label={`Review ${count(today.steps.wordReview.targetCount, "word")}`} variant="secondary" onPress={() => router.navigate("/study")} />
      ) : null}
      {continueReading.length > 0 ? (
        <Stack gap={2}>
          <AppText variant="label" muted>
            Continue reading
          </AppText>
          {continueReading.map((article) => (
            <ArticleCard key={article.id} article={article} />
          ))}
        </Stack>
      ) : null}
      {today.backups.length > 0 ? (
        <Stack gap={2}>
          <AppText variant="label" muted>
            Or try
          </AppText>
          {today.backups.map((article) => (
            <ArticleCard key={article.id} article={article} />
          ))}
        </Stack>
      ) : null}
    </Stack>
  );
}

/** Open assignments, shown only to learners in a class. */
function AssignmentsCard() {
  const assignments = useMyAssignments();
  const open = assignments.data?.assignments.filter((assignment) => assignment.status !== "COMPLETED") ?? [];
  if (open.length === 0) return null;
  return (
    <Card onPress={() => router.push("/assignments")} accessibilityLabel={`${open.length} assignments to do`}>
      <Inline>
        <AppText variant="heading">Assignments</AppText>
        <Badge label={`${open.length} to do`} tone="warning" />
      </Inline>
      <AppText muted numberOfLines={1}>
        {open[0]?.title ?? open[0]?.articleTitle}
      </AppText>
    </Card>
  );
}

export default function TodayScreen() {
  const { palette } = useTheme();
  const queryClient = useQueryClient();
  const today = useToday();
  const stats = useStats();
  const refreshing = today.isRefetching || stats.isRefetching;
  const refetchToday = today.refetch;
  const refetchStats = stats.refetch;
  // Coming back from the reader: refresh the plan, streak, and in-progress list.
  useRefreshOnFocus(
    useCallback(() => {
      void refetchToday();
      void refetchStats();
      void queryClient.invalidateQueries({ queryKey: queryKeys.inProgress });
    }, [refetchToday, refetchStats, queryClient]),
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: palette.bg }} edges={["top"]}>
      <KeyboardAware>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: space[5], gap: space[5] }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                void today.refetch();
                void stats.refetch();
              }}
            />
          }
        >
          <Stack gap={1}>
            <AppText variant="title">Today</AppText>
            {stats.data ? (
              <AppText muted>
                {stats.data.currentStreak}-day streak · {stats.data.todayProgress}/{stats.data.dailyGoal} read today
              </AppText>
            ) : null}
          </Stack>
          <AssignmentsCard />
          {today.isPending ? (
            <LoadingState />
          ) : today.isError ? (
            errorStatus(today.error) === 404 ? (
              <EmptyState
                title="Find something to read"
                description="Pick an article from the library to get started."
                action={<Button label="Open library" onPress={() => router.navigate("/library")} />}
              />
            ) : (
              <ErrorState message={errorMessage(today.error, "Could not load today's plan.")} onRetry={() => void today.refetch()} />
            )
          ) : (
            <TodayPlan today={today.data} />
          )}
        </ScrollView>
      </KeyboardAware>
    </SafeAreaView>
  );
}

function errorStatus(error: unknown): number | undefined {
  return error && typeof error === "object" && "status" in error ? Number(error.status) : undefined;
}
