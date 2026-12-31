import { Spotlight } from "@mantine/spotlight";
import { IconSearch, IconSparkles } from "@tabler/icons-react";
import { Group, Button, VisuallyHidden, Text } from "@mantine/core";
import React, { useState, useMemo, useEffect, useCallback } from "react";
import { useDebouncedValue } from "@mantine/hooks";
import { useTranslation } from "react-i18next";
import { notifications } from "@mantine/notifications";
import { searchSpotlightStore } from "../constants.ts";
import { SearchSpotlightFilters } from "./search-spotlight-filters.tsx";
import { useUnifiedSearch } from "../hooks/use-unified-search.ts";
import { useAiSearch } from "@/features/ai/use-ai-search";
import { SearchResultItem } from "./search-result-item.tsx";
import { RecentlyViewedPages } from "./recently-viewed-pages";
import { isRateLimitError } from "@/lib/api-error";
import classes from "./search-spotlight.module.css";
import { AiSearchResult } from "@/features/ai/ai-search-result";
import { useHasFeature } from "@/features/community/compat";
import { Feature } from "@/features/community/compat";
import { useAiOptions } from "@/features/ai/use-ai-options";

interface SearchSpotlightProps {
  spaceId?: string;
}
export function SearchSpotlight({ spaceId }: SearchSpotlightProps) {
  const opened = React.useSyncExternalStore(
    searchSpotlightStore.subscribe,
    () => searchSpotlightStore.getState().opened,
  );
  const { t } = useTranslation();
  const { data: aiOptions } = useAiOptions();
  const hasAiFeature = aiOptions?.search === true;
  const hasAttachmentIndexing = useHasFeature(Feature.ATTACHMENT_INDEXING);
  const [query, setQuery] = useState("");
  const [debouncedSearchQuery] = useDebouncedValue(query, 300);
  const [filters, setFilters] = useState<{
    spaceId?: string | null;
    spaceArchived?: boolean;
    contentType?: string;
    creatorId?: string | null;
    labelIds?: string[];
    titleOnly?: boolean;
    includeArchived?: boolean;
    verifiedOnly?: boolean;
  }>({
    contentType: "page",
    spaceId,
  });
  const [isAiMode, setIsAiMode] = useState(false);
  const isArchivedSpaceSelected = !!filters.spaceArchived;
  const archivedAiNote = t("AI answers don't cover archived spaces.");

  // Build unified search params
  const searchParams = useMemo(() => {
    const params: any = {
      query: debouncedSearchQuery,
      contentType: filters.contentType || "page", // Only used for frontend routing
    };

    // Handle space filtering - only pass spaceId if a specific space is selected
    if (filters.spaceId) {
      params.spaceId = filters.spaceId;
    }

    if (filters.creatorId) {
      params.creatorId = filters.creatorId;
    }

    if (filters.labelIds?.length) {
      params.labelIds = filters.labelIds;
    }

    if (filters.titleOnly) {
      params.titleOnly = true;
    }

    if (filters.includeArchived) {
      params.includeArchived = true;
    }

    if (filters.verifiedOnly) {
      params.verifiedOnly = true;
    }

    return params;
  }, [debouncedSearchQuery, filters]);

  const {
    data: searchResults,
    isFetching,
    error: searchError,
  } = useUnifiedSearch(
    searchParams,
    !isAiMode // Disable regular search when in AI mode
  );
  const {
    //@ts-ignore
    data: aiSearchResult,
    //@ts-ignore
    isPending: isAiLoading,
    //@ts-ignore
    mutate: triggerAiSearchMutation,
    //@ts-ignore
    reset: resetAiMutation,
    //@ts-ignore
    error: aiSearchError,
    streamingAnswer,
    streamingSources,
    clearStreaming,
  } = useAiSearch();

  // Clear streaming state and mutation data when query changes (user is typing a new query)
  useEffect(() => {
    clearStreaming();
    resetAiMutation();
  }, [query, clearStreaming, resetAiMutation]);

  // Show error notification when AI search fails
  useEffect(() => {
    if (aiSearchError) {
      notifications.show({
        message: aiSearchError.message || t("AI search failed. Please try again."),
        color: "red",
        position: "top-center"
      });
    }
  }, [aiSearchError, t]);

  const isFilterBrowse =
    (filters.labelIds?.length ?? 0) > 0 ||
    !!filters.creatorId ||
    !!filters.verifiedOnly;
  // while the debounce is pending the empty list is not a settled "no results"
  const isQuerySettled = query === debouncedSearchQuery;
  const rateLimitNote = isRateLimitError(searchError)
    ? t("Too many searches. Wait a minute and try again.")
    : null;

  // Determine result type for rendering
  const isAttachmentSearch =
    filters.contentType === "attachment" && hasAttachmentIndexing;

  const resultItems = (searchResults || []).map((result) => (
    <SearchResultItem
      key={result.id}
      result={result}
      isAttachmentResult={isAttachmentSearch}
      showSpace={!filters.spaceId}
    />
  ));

  const handleFiltersChange = useCallback((newFilters: any) => {
    setFilters(newFilters);
  }, [setFilters]);

  const handleAskClick = () => {
    setIsAiMode(!isAiMode);
  };

  const handleAiSearchTrigger = () => {
    if (query.trim() && isAiMode && !isArchivedSpaceSelected) {
      triggerAiSearchMutation(searchParams);
    }
  };

  return (
    <>
      <Spotlight.Root
        size="xl"
        maxHeight={600}
        classNames={{ body: classes.body, actionsList: classes.actionsList }}
        store={searchSpotlightStore}
        query={query}
        onQueryChange={setQuery}
        scrollable
        overlayProps={{
          backgroundOpacity: 0.55,
        }}
      >
        <Group gap="xs" px="sm" pt="sm" pb="xs">
          <Spotlight.Search
            placeholder={isAiMode ? t("Ask a question...") : t("Search...")}
            aria-label={isAiMode ? t("Ask a question...") : t("Search")}
            leftSection={<IconSearch size={20} stroke={1.5} />}
            style={{ flex: 1 }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && isAiMode && query.trim() && !isAiLoading) {
                e.preventDefault();
                handleAiSearchTrigger();
              }
            }}
          />
          {isAiMode && hasAiFeature && (
            <Button
              size="xs"
              leftSection={<IconSparkles size={16} />}
              onClick={handleAiSearchTrigger}
              disabled={!query.trim() || isArchivedSpaceSelected}
              loading={isAiLoading}
            >
              Ask
            </Button>
          )}
        </Group>

        <div
          style={{
            padding: "4px 16px",
          }}
        >
          <SearchSpotlightFilters
            onFiltersChange={handleFiltersChange}
            onAskClick={handleAskClick}
            spaceId={spaceId}
            isAiMode={isAiMode}
          />
        </div>

        <VisuallyHidden role="status" aria-live="polite">
          {isAiMode
            ? isArchivedSpaceSelected
              ? archivedAiNote
              : query.length > 0 && !isAiLoading && !aiSearchResult
                ? t("No answer available")
                : ""
            : (query.length > 0 || isFilterBrowse) && !isFetching
              ? resultItems.length === 0
                ? (rateLimitNote ?? t("No results found"))
                : t("{{count}} results found", { count: resultItems.length })
              : ""}
        </VisuallyHidden>

        <Spotlight.ActionsList>
          {isAiMode && isArchivedSpaceSelected ? (
            <Spotlight.Empty>
              <Text size="sm" c="dimmed">
                {archivedAiNote}
              </Text>
            </Spotlight.Empty>
          ) : isAiMode ? (
            <>
              {query.length === 0 && (
                <Spotlight.Empty>{t("Ask a question...")}</Spotlight.Empty>
              )}
              {query.length > 0 && (isAiLoading || aiSearchResult || streamingAnswer) && (
                <AiSearchResult
                  result={aiSearchResult}
                  isLoading={isAiLoading}
                  streamingAnswer={streamingAnswer}
                  streamingSources={streamingSources}
                />
              )}
              {query.length > 0 && !isAiLoading && !aiSearchResult && (
                <Spotlight.Empty>{t("No answer available")}</Spotlight.Empty>
              )}
            </>
          ) : query.length === 0 && !isFilterBrowse ? (
            filters.contentType === "page" && !isArchivedSpaceSelected ? (
              opened && <RecentlyViewedPages spaceId={filters.spaceId} />
            ) : (
              <Spotlight.Empty>{t("Start typing to search...")}</Spotlight.Empty>
            )
          ) : (
            <>
              {!isFetching && isQuerySettled && resultItems.length === 0 && (
                <Spotlight.Empty>
                  {rateLimitNote ?? t("No results found...")}
                </Spotlight.Empty>
              )}

              {resultItems.length > 0 && <>{resultItems}</>}

              {isFetching && resultItems.length === 0 && (
                <Spotlight.Empty>
                  <Text size="sm" style={{ marginTop: 10 }}>
                    {t("Searching...")}
                  </Text>
                </Spotlight.Empty>
              )}
            </>
          )}
        </Spotlight.ActionsList>
      </Spotlight.Root>
    </>
  );
}
