import { Redirect } from "expo-router";

export { ErrorBoundary } from "@/ui/RecoveryScreen";

/**
 * Landing route for the `readwise://auth` sign-in redirect. The browser auth
 * session normally captures the redirect itself; if the OS delivers it as a
 * deep link instead, send the user back into the app.
 */
export default function AuthRedirect() {
  return <Redirect href="/" />;
}
