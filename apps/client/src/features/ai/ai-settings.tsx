import {
  Alert,
  Button,
  Group,
  Loader,
  Stack,
  Switch,
  Text,
  Title,
} from "@mantine/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { aiError, getAiStatus, setAiOption } from "./ai-service";
import { useAiOptions } from "./use-ai-options";
import { Link } from "react-router-dom";
import { Anchor } from "@mantine/core";

export default function AiSettings() {
  const { t } = useTranslation();
  const options = useAiOptions();
  const status = useQuery({
    queryKey: ["community-ai-status"],
    queryFn: getAiStatus,
    retry: false,
  });
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const update = async (
    key: "search" | "editor" | "chat",
    enabled: boolean,
  ) => {
    setPending(key);
    setError("");
    try {
      await setAiOption(key, enabled);
      await options.refetch();
    } catch (err) {
      setError(aiError(err));
    } finally {
      setPending("");
    }
  };
  return (
    <Stack gap="md">
      <Title order={2}>{t("AI settings")}</Title>
      <Anchor component={Link} to="/settings/ai/mcp">MCP setup</Anchor>
      <Text c="dimmed">
        Manage the AI features available to your workspace.
      </Text>
      {error && <Alert color="red">{error}</Alert>}
      {options.isPending ? (
        <Loader size="sm" />
      ) : options.isError ? (
        <Alert color="red">{aiError(options.error)}</Alert>
      ) : (
        <>
          {status.isPending ? (
            <Text c="dimmed">Checking AI configuration…</Text>
          ) : status.isError ? (
            <Alert color="yellow">{aiError(status.error)}</Alert>
          ) : (
            <Text size="sm">
              {status.data?.configured
                ? `Configured${status.data.deployment ? `: ${status.data.deployment}` : ""}`
                : "AI is not configured on the server."}
            </Text>
          )}
          {(["search", "editor", "chat"] as const).map((key) => (
            <Group key={key} justify="space-between">
              <Text>
                {key === "search"
                  ? "AI answers"
                  : key === "editor"
                    ? "AI editor"
                    : "AI chat"}
              </Text>
              <Switch
                aria-label={
                  key === "search"
                    ? "AI answers"
                    : key === "editor"
                      ? "AI editor"
                      : "AI chat"
                }
                checked={options.data?.[key] ?? false}
                disabled={!options.data?.canManage || !!pending}
                onChange={(event) =>
                  void update(key, event.currentTarget.checked)
                }
              />
            </Group>
          ))}
          {!options.data?.canManage && (
            <Text c="dimmed" size="sm">
              Only workspace owners and admins can change these options.
            </Text>
          )}
        </>
      )}
      <Group>
        <Button
          variant="light"
          onClick={() => {
            void options.refetch();
            void status.refetch();
          }}
        >
          Refresh
        </Button>
      </Group>
    </Stack>
  );
}
