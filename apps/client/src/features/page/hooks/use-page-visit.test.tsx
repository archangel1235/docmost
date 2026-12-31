import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import api from "@/lib/api-client";
import { usePageVisit } from "./use-page-visit";
import { useRecentlyViewedPagesQuery } from "@/features/page/queries/page-query";

vi.mock("@/main", () => ({ queryClient: new QueryClient() }));
vi.mock("@/lib/api-client", () => ({ default: { post: vi.fn() } }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const wrapper = ({ children }: React.PropsWithChildren) => (
  <StrictMode>
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  </StrictMode>
);
const page = {
  id: "00000000-0000-4000-8000-000000000001",
  isBase: false,
  deletedAt: null,
};
const space = { archivedAt: null };
const post = vi.mocked(api.post);

afterEach(() => {
  client.clear();
  post.mockReset();
  vi.unstubAllGlobals();
});

it("records the canonical id once per navigation, including a return after a failed load", () => {
  post.mockRejectedValue(new Error("offline"));
  const { rerender } = renderHook(
    ({ route, data }) => usePageVisit(route, data, space),
    { wrapper, initialProps: { route: "slug", data: page } },
  );
  rerender({ route: "slug", data: { ...page } });
  rerender({ route: "slug", data: undefined });
  rerender({ route: "slug", data: page });
  expect(post).toHaveBeenCalledExactlyOnceWith("/pages/visit", { pageId: page.id });

  rerender({ route: "missing", data: undefined });
  rerender({ route: "slug", data: page });
  expect(post).toHaveBeenCalledTimes(2);
});

it("skips missing, trashed and archived pages and unsupported bases", () => {
  const { rerender } = renderHook(
    ({ data, parent }) => usePageVisit("slug", data, parent),
    { wrapper, initialProps: { data: page, parent: undefined as typeof space } },
  );
  rerender({ data: { ...page, deletedAt: new Date() }, parent: space });
  rerender({ data: page, parent: { archivedAt: new Date() } });
  expect(post).not.toHaveBeenCalled();

  rerender({ data: { ...page, isBase: true }, parent: space });
  expect(post).not.toHaveBeenCalled();
});

it("replaces an in-flight first read when the visit succeeds", async () => {
  let finishVisit: () => void;
  post
    .mockImplementationOnce(() => new Promise((resolve) => {
      finishVisit = () => resolve(undefined);
    }))
    .mockImplementationOnce(() => new Promise(() => {}))
    .mockResolvedValueOnce({ data: [page] });
  renderHook(() => usePageVisit("slug", page, space), { wrapper });
  const { result } = renderHook(() => useRecentlyViewedPagesQuery(), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  expect(result.current.isFetching).toBe(true);
  const { signal } = post.mock.calls[1][2];

  await act(async () => finishVisit());
  await waitFor(() => expect(result.current.data).toEqual([page]));
  expect(signal.aborted).toBe(true);
  expect(post).toHaveBeenLastCalledWith(
    "/pages/recently-viewed", undefined, expect.objectContaining({ signal: expect.anything() }),
  );
});
