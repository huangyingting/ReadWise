import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { markLearningChanged, refreshOnReturn } from "@/api/refresh";

jest.mock("expo-router", () => ({ useFocusEffect: jest.fn() }));

const KEYS = [["today"], ["feed"]];

function setup() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 5 * 60_000, retry: false } } });
  const fetches: string[] = [];
  const queryFn = (name: string) => async () => {
    fetches.push(name);
    return name;
  };
  // "today" is on screen; "feed" is cached but off screen.
  const today = new QueryObserver(queryClient, { queryKey: ["today"], queryFn: queryFn("today") });
  const unsubscribeToday = today.subscribe(() => undefined);
  return {
    queryClient,
    fetches,
    queryFn,
    unsubscribe: () => {
      unsubscribeToday();
      queryClient.clear();
    },
  };
}

async function settle(queryClient: QueryClient) {
  while (queryClient.isFetching() > 0) await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("refreshOnReturn", () => {
  it("costs no network when nothing changed and nothing is stale", async () => {
    const { queryClient, fetches, queryFn, unsubscribe } = setup();
    await queryClient.fetchQuery({ queryKey: ["feed"], queryFn: queryFn("feed") });
    await settle(queryClient);
    fetches.length = 0;

    refreshOnReturn(queryClient, KEYS);
    await settle(queryClient);
    expect(fetches).toEqual([]);
    unsubscribe();
  });

  it("refetches on-screen data fetched before learning changed, and leaves off-screen data for later", async () => {
    const { queryClient, fetches, queryFn, unsubscribe } = setup();
    await queryClient.fetchQuery({ queryKey: ["feed"], queryFn: queryFn("feed") });
    await settle(queryClient);
    fetches.length = 0;

    await new Promise((resolve) => setTimeout(resolve, 2));
    markLearningChanged([["today"], ["feed"]]);
    refreshOnReturn(queryClient, KEYS);
    await settle(queryClient);
    expect(fetches).toEqual(["today"]);
    expect(queryClient.getQueryState(["feed"])?.isInvalidated).toBe(true);

    // Already refreshed: returning again costs nothing.
    fetches.length = 0;
    refreshOnReturn(queryClient, KEYS);
    await settle(queryClient);
    expect(fetches).toEqual([]);
    unsubscribe();
  });

  it("refreshes only what the change named", async () => {
    const { queryClient, fetches, unsubscribe } = setup();
    await settle(queryClient);
    fetches.length = 0;

    await new Promise((resolve) => setTimeout(resolve, 2));
    // A change the on-screen "today" does not show.
    markLearningChanged([["feed"]]);
    refreshOnReturn(queryClient, KEYS);
    await settle(queryClient);
    expect(fetches).toEqual([]);
    unsubscribe();
  });

  it("refetches on-screen data that another mutation marked stale", async () => {
    const { queryClient, fetches, unsubscribe } = setup();
    await settle(queryClient);
    fetches.length = 0;

    await queryClient.invalidateQueries({ queryKey: ["today"], refetchType: "none" });
    expect(fetches).toEqual([]);
    refreshOnReturn(queryClient, KEYS);
    await settle(queryClient);
    expect(fetches).toEqual(["today"]);
    unsubscribe();
  });
});
