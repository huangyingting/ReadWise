"use server";

import { redirect } from "next/navigation";
import { loadSession } from "@/lib/auth/session-core";
import { createDeviceAuthCode } from "@/lib/auth/device-sessions";
import { appRedirect, authorizePath, parseAuthorizeRequest } from "@/lib/auth/mobile-authorize";

function formParams(formData: FormData): Record<string, string> {
  const params: Record<string, string> = {};
  for (const key of ["redirect_uri", "code_challenge", "code_challenge_method", "state"]) {
    const value = formData.get(key);
    if (typeof value === "string") params[key] = value;
  }
  return params;
}

/** Approves the device: mints a one-time code and returns to the app. */
export async function approveDevice(formData: FormData): Promise<void> {
  const parsed = parseAuthorizeRequest(formParams(formData));
  if (!parsed.ok) redirect("/mobile/authorize");
  const { request } = parsed;
  const session = await loadSession();
  if (!session) redirect(`/signin?callbackUrl=${encodeURIComponent(authorizePath(request))}`);
  const code = await createDeviceAuthCode({
    userId: session.user.id,
    codeChallenge: request.codeChallenge,
    redirectUri: request.redirectUri,
  });
  redirect(appRedirect(request.redirectUri, { code, state: request.state }));
}
