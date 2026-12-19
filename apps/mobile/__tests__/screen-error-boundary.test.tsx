import { Text } from "react-native";
import { fireEvent, renderRouter, screen } from "expo-router/testing-library";
import RootLayout, { ErrorBoundary } from "@/app/_layout";
import { ErrorBoundary as ScreenBoundary } from "@/ui/RecoveryScreen";

jest.mock("@/auth/AuthProvider", () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => children,
  useAuth: () => ({ status: "signedIn" }),
}));

afterEach(() => {
  jest.restoreAllMocks();
});

test("a screen's own boundary keeps the app mounted around a failing screen", async () => {
  jest.spyOn(console, "warn").mockImplementation(() => {});
  jest.spyOn(console, "error").mockImplementation(() => {});
  global.fetch = jest.fn(async () => new Response("{}", { status: 200 })) as unknown as typeof fetch;
  let rootRenders = 0;
  function CountingRoot() {
    rootRenders += 1;
    return <RootLayout />;
  }
  let broken = true;
  function Flaky() {
    if (broken) throw new TypeError("render failed");
    return <Text>Today home</Text>;
  }
  await renderRouter(
    {
      _layout: { default: CountingRoot, ErrorBoundary },
      "(tabs)/index": { default: Flaky, ErrorBoundary: ScreenBoundary },
      "sign-in": () => <Text>Sign in form</Text>,
      auth: () => null,
    },
    { initialUrl: "/" },
  );
  expect(await screen.findByText("Something went wrong")).toBeOnTheScreen();
  const rendersAtFailure = rootRenders;
  broken = false;
  fireEvent.press(screen.getByText("Try again"));
  expect(await screen.findByText("Today home")).toBeOnTheScreen();
  expect(rootRenders).toBe(rendersAtFailure);
});
