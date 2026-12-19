import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Smartphone, Check } from "lucide-react";
import { AuthShell } from "@/components/auth/AuthShell";
import { Button, FormActions, Stack } from "@/components/ui";
import { buttonVariants } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { loadSession } from "@/lib/auth/session-core";
import {
  appRedirect,
  authorizePath,
  parseAuthorizeRequest,
  type AuthorizeParams,
} from "@/lib/auth/mobile-authorize";
import { approveDevice } from "./actions";

export const metadata: Metadata = { title: "Sign in to the ReadWise app" };

export default async function MobileAuthorizePage({
  searchParams,
}: {
  searchParams: Promise<AuthorizeParams>;
}) {
  const parsed = parseAuthorizeRequest(await searchParams);
  if (!parsed.ok) {
    return (
      <AuthShell title="Sign in to the ReadWise app" description="Connect your phone or tablet to your account." backHref="/" backLabel="Back to home">
        <Notice tone="danger">{parsed.error}</Notice>
      </AuthShell>
    );
  }

  const { request } = parsed;
  const session = await loadSession();
  if (!session) redirect(`/signin?callbackUrl=${encodeURIComponent(authorizePath(request))}`);

  const account = session.user.email ?? session.user.name ?? "your account";
  return (
    <AuthShell
      title="Sign in to the ReadWise app"
      description="Allow this device to use your ReadWise account."
      backHref="/"
      backLabel="Back to home"
    >
      <Stack gap="4">
        <Notice tone="neutral">
          The ReadWise app is asking to sign in as <strong>{account}</strong>. Only continue if you
          started this from the app on your own device.
        </Notice>
        <form action={approveDevice}>
          <input type="hidden" name="redirect_uri" value={request.redirectUri} />
          <input type="hidden" name="code_challenge" value={request.codeChallenge} />
          <input type="hidden" name="code_challenge_method" value="S256" />
          <input type="hidden" name="state" value={request.state} />
          <FormActions align="stretch">
            <Button type="submit" size="lg" className="w-full" leadingIcon={<Check size={18} aria-hidden />}>
              Allow and return to the app
            </Button>
          </FormActions>
        </form>
        <a
          href={appRedirect(request.redirectUri, { error: "access_denied", state: request.state })}
          className={buttonVariants({ variant: "ghost", size: "lg", className: "w-full" })}
        >
          <Smartphone size={18} aria-hidden />
          Cancel
        </a>
      </Stack>
    </AuthShell>
  );
}
