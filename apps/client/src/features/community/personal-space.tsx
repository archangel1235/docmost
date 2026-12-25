import { useState } from "react";
import {
  Alert,
  Button,
  Group,
  Loader,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { Link, useNavigate } from "react-router-dom";
import { getSpaceUrl } from "@/lib/config";
import { createPersonalSpace, integrationError } from "./integration-service";
import { useNativePersonalSpace } from "./use-integrations";

export default function PersonalSpace() {
  const personal = useNativePersonalSpace();
  const navigate = useNavigate();
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await createPersonalSpace(
        (name ?? personal.data?.suggestedName ?? "").trim(),
      );
      if (result.space) {
        await personal.refetch();
        navigate(getSpaceUrl(result.space.slug));
      }
    } catch (err) {
      setError(integrationError(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Stack gap="md">
      <Title order={2}>Personal space</Title>
      {personal.isPending ? (
        <Loader size="sm" aria-label="Loading personal space" />
      ) : personal.isError ? (
        <Alert color="red">{integrationError(personal.error)}</Alert>
      ) : personal.data?.space ? (
        <Group justify="space-between">
          <div>
            <Text fw={500}>{personal.data.space.name}</Text>
            <Text size="sm" c="dimmed">
              Only you are a member unless you explicitly invite someone.
            </Text>
          </div>
          <Button component={Link} to={getSpaceUrl(personal.data.space.slug)}>
            Open personal space
          </Button>
        </Group>
      ) : (
        <form onSubmit={create}>
          <Stack gap="sm">
            <Text c="dimmed">
              A private space for your own notes and pages. Other users are not
              added automatically.
            </Text>
            <TextInput
              label="Space name"
              value={name ?? personal.data?.suggestedName ?? ""}
              onChange={(event) => setName(event.currentTarget.value)}
              minLength={2}
              maxLength={100}
              required
            />
            <Button
              type="submit"
              loading={busy}
              disabled={
                personal.data?.enabled === false ||
                (name ?? personal.data?.suggestedName ?? "").trim().length < 2
              }
            >
              Create personal space
            </Button>
            {personal.data?.enabled === false && (
              <Text c="dimmed">
                Personal spaces are disabled for this workspace.
              </Text>
            )}
          </Stack>
        </form>
      )}
      {error && <Alert color="red">{error}</Alert>}
    </Stack>
  );
}
