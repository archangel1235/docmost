import { Alert, Group, Stack, Switch, Text } from "@mantine/core";
import { useState } from "react";
import { integrationError, setWorkspaceOption } from "./integration-service";
import { useWorkspaceOptions } from "./use-integrations";

export function WorkspaceOptions() {
  const options = useWorkspaceOptions();
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const update = async (key: "personal" | "templates", value: boolean) => {
    setPending(key);
    setError("");
    try {
      await setWorkspaceOption(key, value);
      await options.refetch();
    } catch (err) {
      setError(integrationError(err));
    } finally {
      setPending("");
    }
  };
  return (
    <Stack gap="md">
      {options.isError && (
        <Alert color="red">{integrationError(options.error)}</Alert>
      )}
      {error && <Alert color="red">{error}</Alert>}
      {(["personal", "templates"] as const).map((key) => (
        <Group key={key} justify="space-between" wrap="nowrap">
          <div>
            <Text>
              {key === "personal"
                ? "Allow personal spaces"
                : "Allow members to create templates"}
            </Text>
            <Text size="sm" c="dimmed">
              {key === "personal"
                ? "Members can create a private space for their own pages."
                : "Space writers can create and edit templates; space admins can always manage them."}
            </Text>
          </div>
          <Switch
            aria-label={
              key === "personal"
                ? "Toggle allow personal spaces"
                : "Toggle allow members to create templates"
            }
            checked={options.data?.[key] ?? false}
            disabled={!options.data?.canManage || !!pending}
            onChange={(event) => void update(key, event.currentTarget.checked)}
          />
        </Group>
      ))}
    </Stack>
  );
}
