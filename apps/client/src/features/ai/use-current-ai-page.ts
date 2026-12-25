import { useAtomValue } from "jotai";
import { matchPath, useLocation } from "react-router-dom";
import { pageEditorBindingAtom } from "@/features/editor/atoms/editor-atoms";
import { usePageQuery } from "@/features/page/queries/page-query";
import { extractPageSlugId } from "@/lib";

export function aiPageRoute(pathname: string) {
  const page =
    matchPath("/s/:spaceSlug/p/:pageSlug", pathname) ??
    matchPath("/p/:pageSlug", pathname);
  if (page) return extractPageSlugId(page.params.pageSlug);
  return matchPath("/base/:pageId", pathname)?.params.pageId;
}

export function useCurrentAiPage() {
  const { pathname } = useLocation();
  const binding = useAtomValue(pageEditorBindingAtom);
  const routeId = aiPageRoute(pathname);
  const query = usePageQuery({ pageId: routeId });
  const page = query.data;
  const matches = page && (page.id === routeId || page.slugId === routeId);
  if (matches) return { page, isPending: false, isError: false };
  if (
    binding &&
    (binding.pageId === routeId ||
      binding.slugId === routeId ||
      (!routeId && pathname.includes("/p/")))
  ) {
    return {
      page: { id: binding.pageId, spaceId: undefined },
      isPending: false,
      isError: false,
    };
  }
  return {
    page: undefined,
    isPending: !!routeId && query.isPending,
    isError: !!routeId && query.isError,
  };
}
