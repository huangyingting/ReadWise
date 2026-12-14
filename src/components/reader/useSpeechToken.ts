"use client";

import { ApiError, endpoints } from "@readwise/contracts";
import { api } from "@/lib/api-v1/web-client";
import { useCallback, useState } from "react";
import type { SpeechTokenResult } from "@/components/reader/pronunciationTypes";

type SpeechTokenCache = { token: string; region: string };
const SPEECH_RETRY_MESSAGE = "Speech service is temporarily unavailable. Try again shortly.";

export function useSpeechToken() {
  const [tokenCache, setTokenCache] = useState<SpeechTokenCache | null>(null);

  const fetchToken = useCallback(async (): Promise<SpeechTokenResult> => {
    try {
      const data = await api.call(endpoints.getSpeechToken, {});
      if (!data.configured) return { status: "unconfigured" };
      return { status: "ok", token: data.token, region: data.region };
    } catch (err) {
      const message = err instanceof ApiError && err.status === 502 ? SPEECH_RETRY_MESSAGE : undefined;
      return { status: "transient", message };
    }
  }, []);

  const rememberToken = useCallback((token: string, region: string) => {
    setTokenCache({ token, region });
  }, []);

  return { tokenCache, rememberToken, fetchToken };
}
