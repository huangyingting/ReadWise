import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { ApiError } from "@readwise/contracts";
import SignInScreen from "@/app/sign-in";
import { SignInError } from "@/auth/session";

const mockSignInWithPassword = jest.fn();
const mockSignInWithBrowser = jest.fn();

jest.mock("@/auth/AuthProvider", () => ({
  useAuth: () => ({ signInWithPassword: mockSignInWithPassword, signInWithBrowser: mockSignInWithBrowser }),
}));

jest.mock("react-native-safe-area-context", () => {
  const { View } = jest.requireActual("react-native");
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});

beforeEach(() => {
  mockSignInWithPassword.mockReset();
  mockSignInWithBrowser.mockReset();
});

test("password sign-in is enabled once both fields are filled", async () => {
  mockSignInWithPassword.mockResolvedValue(undefined);
  await render(<SignInScreen />);
  const submit = screen.getByRole("button", { name: "Sign in" });
  expect(submit).toBeDisabled();

  await fireEvent.changeText(screen.getByLabelText("Email"), "  ada@test  ");
  await fireEvent.changeText(screen.getByLabelText("Password"), "secret");
  await fireEvent.press(screen.getByRole("button", { name: "Sign in" }));

  await waitFor(() => expect(mockSignInWithPassword).toHaveBeenCalledWith("ada@test", "secret"));
});

test("server errors are shown; a cancelled browser sign-in is silent", async () => {
  mockSignInWithPassword.mockRejectedValue(new ApiError(401, "Invalid email or password"));
  await render(<SignInScreen />);
  await fireEvent.changeText(screen.getByLabelText("Email"), "ada@test");
  await fireEvent.changeText(screen.getByLabelText("Password"), "wrong");
  await fireEvent.press(screen.getByRole("button", { name: "Sign in" }));
  expect(await screen.findByText("Invalid email or password")).toBeOnTheScreen();

  mockSignInWithBrowser.mockRejectedValue(new SignInError("Sign-in was cancelled.", "cancelled"));
  await fireEvent.press(screen.getByRole("button", { name: "Continue in browser" }));
  await waitFor(() => expect(screen.queryByText("Invalid email or password")).toBeNull());
  expect(screen.queryByText("Sign-in was cancelled.")).toBeNull();
});
