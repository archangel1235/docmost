import {
  Alert,
  Button,
  Group,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AiSearchResult } from "./ai-search-result";
import { aiError } from "./ai-service";
import { useAiOptions } from "./use-ai-options";
import { useAiSearch } from "./use-ai-search";

export function AiLegacyTools({ editor = false }: { editor?: boolean }) {
  const [params] = useSearchParams();
  const [query, setQuery] = useState(params.get("q") || "");
  const options = useAiOptions();
  const search = useAiSearch();
  if (editor)
    return (
      <Stack gap="md">
        <Title order={2}>Editor assistance</Title>
        <Text>
          Select text in an editable document, then choose AI assistance from
          the toolbar. The native editor pane opens beside your document.
        </Text>
        <Group>
          <Button component={Link} to="/home" variant="default">
            Go to home
          </Button>
          <Button
            component={Link}
            to="/integrations/ai?tab=chat"
            variant="light"
          >
            Open AI chat
          </Button>
        </Group>
      </Stack>
    );
  return (
    <Stack gap="md">
      <Title order={2}>AI-powered search</Title>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (query.trim() && options.data?.search)
            void search.mutate({ query: query.trim() });
        }}
      >
        <Group align="end">
          <TextInput
            label="Question"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            style={{ flex: 1 }}
          />
          <Button
            type="submit"
            disabled={!options.data?.search || !query.trim()}
            loading={search.isPending}
          >
            Ask AI
          </Button>
        </Group>
      </form>
      {options.data?.search === false && (
        <Alert color="gray">AI search is disabled for this workspace.</Alert>
      )}
      {search.error && <Alert color="red">{aiError(search.error)}</Alert>}
      {(search.isPending || search.data) && (
        <AiSearchResult result={search.data} isLoading={search.isPending} />
      )}
    </Stack>
  );
}
