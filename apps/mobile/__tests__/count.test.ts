import { count } from "@/lib/count";

test("count pairs a number with the right noun form", () => {
  expect(count(1, "card")).toBe("1 card");
  expect(count(0, "card")).toBe("0 cards");
  expect(count(3, "day")).toBe("3 days");
  expect(count(2, "entry", "entries")).toBe("2 entries");
});
