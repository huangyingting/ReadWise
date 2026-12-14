"use client";

import { endpoints } from "@readwise/contracts";
import { api } from "@/lib/api-v1/web-client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { t } from "@/lib/i18n";

interface SeriesEnrollButtonProps {
  seriesId: string;
  enrolled: boolean;
}

/**
 * Enroll / unenroll control for a curated reading series (#813). Calls the
 * access-checked `PUT`/`DELETE /api/v1/series/{id}/enrollment` endpoints and refreshes
 * the server component so the enrollment state re-renders. Carries no article
 * content — only the series id.
 */
export function SeriesEnrollButton({ seriesId, enrolled }: SeriesEnrollButtonProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState(false);

  async function toggle() {
    if (busy) return;
    setBusy(true);
    try {
      await api.call(enrolled ? endpoints.leaveSeries : endpoints.enrollInSeries, { params: { id: seriesId } });
      startTransition(() => router.refresh());
    } catch {
      // Leave the button as it was; the learner can try again.
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button
      type="button"
      variant={enrolled ? "secondary" : "primary"}
      onClick={toggle}
      disabled={busy || pending}
    >
      {enrolled ? t("series.action.unenroll") : t("series.action.enroll")}
    </Button>
  );
}
