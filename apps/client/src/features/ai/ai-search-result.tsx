import { Stack, Text } from "@mantine/core";
import { AiSources } from "./ai-chat";
import type { AiResult, AiSource } from "./ai-service";

export function AiSearchResult({
  result,
  isLoading,
  streamingAnswer,
  streamingSources,
}: {
  result?: AiResult;
  isLoading?: boolean;
  streamingAnswer?: string;
  streamingSources?: AiSource[];
}) {
  return (
    <Stack gap="xs" p="sm">
      <Text size="sm" style={{ whiteSpace: "pre-wrap" }}>
        {isLoading
          ? "Searching…"
          : result?.answer || result?.content || streamingAnswer}
      </Text>
      <AiSources sources={result?.sources || streamingSources} />
    </Stack>
  );
}
