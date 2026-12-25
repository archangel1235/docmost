import { useQuery } from "@tanstack/react-query";
import { getAiOptions } from "./ai-service";

export function useAiOptions() {
  return useQuery({
    queryKey: ["community-ai-options"],
    queryFn: getAiOptions,
    staleTime: 30_000,
    retry: false,
  });
}
