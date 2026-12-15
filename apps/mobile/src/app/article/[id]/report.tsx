import { useState } from "react";
import { Stack as RouterStack, useLocalSearchParams } from "expo-router";
import { useReportArticle, type ReportReason } from "@/api/reader-tools";
import { ChoiceChips } from "@/ui/ChoiceChips";
import { AppText, Button, Screen, Stack, TextField, errorMessage } from "@/ui/primitives";

export { ErrorBoundary } from "@/ui/RecoveryScreen";

/** Learner-facing wording for each report reason, in display order. */
const REPORT_REASON_OPTIONS: { value: ReportReason; label: string }[] = [
  { value: "EXTRACTION_BROKEN", label: "Text is broken or missing" },
  { value: "WRONG_LEVEL", label: "Wrong reading level" },
  { value: "INACCURATE_AI", label: "Wrong translation, definition, or quiz" },
  { value: "UNSAFE_CONTENT", label: "Unsafe or inappropriate content" },
  { value: "CLASSROOM_CONCERN", label: "Not suitable for a class" },
  { value: "RIGHTS_COPYRIGHT", label: "Copyright or rights problem" },
  { value: "OTHER", label: "Something else" },
];

const NOTE_MAX = 500;

export default function ReportArticleScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const report = useReportArticle(id);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState("");

  return (
    <Screen edges={["bottom"]}>
      <RouterStack.Screen options={{ title: "Report a problem" }} />
      {report.isSuccess ? (
        <AppText tone="success">Thanks — your report was sent to the ReadWise team.</AppText>
      ) : (
        <Stack gap={4}>
          <Stack gap={2}>
            <AppText variant="label">What&apos;s wrong with this article?</AppText>
            <ChoiceChips
              label="Reason"
              options={REPORT_REASON_OPTIONS}
              selected={reason ? [reason] : []}
              onToggle={setReason}
            />
          </Stack>
          <TextField
            label="Details (optional)"
            value={note}
            onChangeText={setNote}
            maxLength={NOTE_MAX}
            multiline
            placeholder="Don't include personal information."
          />
          {report.isError ? <AppText tone="danger">{errorMessage(report.error, "Could not send your report.")}</AppText> : null}
          <Button
            label="Send report"
            disabled={!reason}
            loading={report.isPending}
            onPress={() => reason && report.mutate({ reason, note })}
          />
        </Stack>
      )}
    </Screen>
  );
}
