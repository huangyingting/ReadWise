import { AppState, Text, type AppStateStatus } from "react-native";
import { focusManager } from "@tanstack/react-query";
import { renderRouter, screen } from "expo-router/testing-library";
import RootLayout from "@/app/_layout";

let mockStatus: "loading" | "signedOut" | "signedIn" = "signedOut";

jest.mock("@/auth/AuthProvider", () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => children,
  useAuth: () => ({ status: mockStatus }),
}));

const routes = {
  _layout: RootLayout,
  "(tabs)/index": () => <Text>Today home</Text>,
  "sign-in": () => <Text>Sign in form</Text>,
  auth: () => null,
};

beforeEach(() => {
  jest.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

test("a signed-out launch lands on sign-in instead of the protected home", async () => {
  mockStatus = "signedOut";
  await renderRouter(routes, { initialUrl: "/" });
  expect(await screen.findByText("Sign in form")).toBeOnTheScreen();
  expect(screen.queryByText("Today home")).toBeNull();
});

test("a signed-in user who opens sign-in is sent home", async () => {
  mockStatus = "signedIn";
  await renderRouter(routes, { initialUrl: "/sign-in" });
  expect(await screen.findByText("Today home")).toBeOnTheScreen();
  expect(screen.queryByText("Sign in form")).toBeNull();
});

test("returning to the app marks queries focused so stale data refetches", async () => {
  mockStatus = "signedIn";
  let onChange: ((state: AppStateStatus) => void) | undefined;
  jest.spyOn(AppState, "addEventListener").mockImplementation((_type, listener) => {
    onChange = listener as (state: AppStateStatus) => void;
    return { remove: jest.fn() } as never;
  });
  const setFocused = jest.spyOn(focusManager, "setFocused");
  await renderRouter(routes, { initialUrl: "/" });
  onChange?.("background");
  onChange?.("active");
  expect(setFocused.mock.calls).toEqual([[false], [true]]);
});
