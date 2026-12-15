import { FlatList, View } from "react-native";
import { Stack as RouterStack, router } from "expo-router";
import type { StudentAssignment } from "@readwise/contracts";
import { useMarkAssignment, useMyAssignments } from "@/api/account";
import { AppText, Badge, Button, Card, EmptyState, ErrorState, Inline, LoadingState, errorMessage } from "@/ui/primitives";
import { space, useTheme } from "@/ui/theme";

export { ErrorBoundary } from "@/ui/RecoveryScreen";

const STATUS = {
  ASSIGNED: { label: "To do", tone: "neutral" },
  IN_PROGRESS: { label: "In progress", tone: "warning" },
  COMPLETED: { label: "Done", tone: "success" },
} as const;

function dueLabel(dueDate: string | null): string | null {
  if (!dueDate) return null;
  return `Due ${new Date(dueDate).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
}

function AssignmentCard({
  assignment,
  busy,
  onMark,
}: {
  assignment: StudentAssignment;
  busy: boolean;
  onMark: (status: "COMPLETED" | "IN_PROGRESS") => void;
}) {
  const status = STATUS[assignment.status];
  const due = dueLabel(assignment.dueDate);
  const done = assignment.status === "COMPLETED";
  return (
    <Card>
      <Inline>
        <Badge label={status.label} tone={status.tone} />
        {due ? <Badge label={due} /> : null}
        {assignment.points !== null ? (
          <Badge label={assignment.pointsAwarded !== null ? `${assignment.pointsAwarded}/${assignment.points} pts` : `${assignment.points} pts`} />
        ) : null}
      </Inline>
      <AppText variant="heading">{assignment.title ?? assignment.articleTitle}</AppText>
      <AppText variant="caption" muted>
        {assignment.classroomName}
        {assignment.textSet ? ` · ${assignment.textSet.title}` : ""}
      </AppText>
      {assignment.instructions ? <AppText>{assignment.instructions}</AppText> : null}
      {assignment.feedback ? (
        <AppText muted>
          Teacher feedback: {assignment.feedback}
        </AppText>
      ) : null}
      <Inline>
        <Button
          label="Read"
          variant="secondary"
          onPress={() => router.push({ pathname: "/article/[id]", params: { id: assignment.articleId } })}
        />
        {assignment.quizScore === null ? (
          <Button
            label={done ? "Mark not done" : "Mark done"}
            variant="ghost"
            loading={busy}
            onPress={() => onMark(done ? "IN_PROGRESS" : "COMPLETED")}
          />
        ) : null}
      </Inline>
    </Card>
  );
}

export default function AssignmentsScreen() {
  const { palette } = useTheme();
  const assignments = useMyAssignments();
  const mark = useMarkAssignment();
  const header = <RouterStack.Screen options={{ title: "Assignments" }} />;

  if (assignments.isPending) return <View style={{ flex: 1, backgroundColor: palette.bg }}>{header}<LoadingState /></View>;
  if (assignments.isError) {
    return (
      <View style={{ flex: 1, backgroundColor: palette.bg }}>
        {header}
        <ErrorState message={errorMessage(assignments.error, "Could not load your assignments.")} onRetry={() => void assignments.refetch()} />
      </View>
    );
  }
  return (
    <View style={{ flex: 1, backgroundColor: palette.bg }}>
      {header}
      <FlatList
        data={assignments.data.assignments}
        keyExtractor={(assignment) => assignment.assignmentId}
        renderItem={({ item }) => (
          <AssignmentCard
            assignment={item}
            busy={mark.isPending && mark.variables?.id === item.assignmentId}
            onMark={(status) => mark.mutate({ id: item.assignmentId, status })}
          />
        )}
        ItemSeparatorComponent={() => <View style={{ height: space[3] }} />}
        contentContainerStyle={{ padding: space[5], gap: space[4] }}
        ListHeaderComponent={mark.isError ? <AppText tone="danger">{errorMessage(mark.error, "Could not update the assignment.")}</AppText> : undefined}
        ListEmptyComponent={<EmptyState title="No assignments" description="Readings your teachers assign will appear here." />}
      />
    </View>
  );
}
