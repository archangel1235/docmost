import { useCallback, useState } from "react";
import { aiSearch, type AiResult } from "./ai-service";

export function useAiSearch() {
  const [data, setData] = useState<AiResult | undefined>();
  const [error, setError] = useState<Error | undefined>();
  const [isPending, setPending] = useState(false);
  const reset = useCallback(() => {
    setData(undefined);
    setError(undefined);
  }, []);
  const mutate = useCallback(
    async ({ query, spaceId }: { query: string; spaceId?: string }) => {
      setPending(true);
      setError(undefined);
      try {
        setData(await aiSearch(query, spaceId));
      } catch (err) {
        setError(err instanceof Error ? err : new Error("AI search failed"));
      } finally {
        setPending(false);
      }
    },
    [],
  );
  return {
    data,
    isPending,
    mutate,
    reset,
    error,
    streamingAnswer: "",
    streamingSources: [],
    clearStreaming: reset,
  };
}
