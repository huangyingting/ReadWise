import { Text } from "react-native";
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
