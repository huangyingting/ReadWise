import { fireEvent, render, screen } from "@testing-library/react-native";
import { ProfileForm } from "@/ui/ProfileForm";

test("submit stays disabled until a level is chosen, then sends level, topics, and goal", async () => {
  const onSubmit = jest.fn();
  await render(
    <ProfileForm initial={{ level: null, topics: [], dailyGoal: 2 }} submitLabel="Start reading" saving={false} error={null} onSubmit={onSubmit} />,
  );
  expect(screen.getByRole("button", { name: "Start reading" })).toBeDisabled();

  await fireEvent.press(screen.getByRole("radio", { name: "B1 · Intermediate" }));
  await fireEvent.press(screen.getByRole("checkbox", { name: "Science" }));
  await fireEvent.press(screen.getByRole("checkbox", { name: "History" }));
  await fireEvent.press(screen.getByRole("checkbox", { name: "Science" }));
  await fireEvent.press(screen.getByRole("radio", { name: "3" }));
  await fireEvent.press(screen.getByRole("button", { name: "Start reading" }));

  expect(onSubmit).toHaveBeenCalledWith({ level: "B1", topics: ["history"], dailyGoal: 3 });
});

test("shows the save error and offers the level check when provided", async () => {
  const onPlacement = jest.fn();
  await render(
    <ProfileForm
      initial={{ level: "A2", topics: ["tech"], dailyGoal: 1 }}
      submitLabel="Save"
      saving={false}
      error="Could not save your profile."
      onSubmit={jest.fn()}
      onPlacement={onPlacement}
    />,
  );
  expect(screen.getByText("Could not save your profile.")).toBeOnTheScreen();
  expect(screen.getByRole("checkbox", { name: "Tech" })).toBeChecked();
  await fireEvent.press(screen.getByRole("button", { name: "Not sure? Take a quick check" }));
  expect(onPlacement).toHaveBeenCalled();
});
