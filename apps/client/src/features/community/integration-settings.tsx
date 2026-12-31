import { useState } from "react";
import {
  Alert,
  Anchor,
  Button,
  Code,
  Group,
  Loader,
  Modal,
  Select,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import useUserRole from "@/hooks/use-user-role";
import {
  createApiKey,
  getApiKeys,
  getGoogleAccessRequests,
  decideGoogleAccessRequest,
  integrationError,
  revokeApiKey,
} from "./integration-service";
import { useIntegrationHealth } from "./use-integrations";

type Tab = "sso" | "api" | "mcp";
const tabs = ["sso", "api", "mcp"] as const;

export function IntegrationSettings({ tab }: { tab?: Tab }) {
  const [search] = useSearchParams();
  const selected =
    tab ??
    (tabs.includes(search.get("tab") as Tab)
      ? (search.get("tab") as Tab)
      : "api");
  const { isOwner } = useUserRole();
  return (
    <Stack gap="md">
      <Title order={2}>
        {selected === "sso"
          ? "Security & SSO"
          : selected === "mcp"
            ? "MCP setup"
            : "API management"}
      </Title>
      <Group gap="xs">
        <Anchor
          component={Link}
          to="/settings/security"
          aria-current={selected === "sso" ? "page" : undefined}
        >
          Google SSO
        </Anchor>
        <Anchor
          component={Link}
          to="/settings/api-keys"
          aria-current={selected === "api" ? "page" : undefined}
        >
          API keys
        </Anchor>
        <Anchor
          component={Link}
          to="/settings/ai/mcp"
          aria-current={selected === "mcp" ? "page" : undefined}
        >
          MCP
        </Anchor>
      </Group>
      {!isOwner ? (
        <Alert color="yellow">
          Only the workspace owner can manage these integrations.
        </Alert>
      ) : selected === "sso" ? (
        <SecuritySettings />
      ) : selected === "api" ? (
        <KeysSettings />
      ) : (
        <McpSettings />
      )}
    </Stack>
  );
}

function Endpoint({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Group gap="sm">
      <Code style={{ overflowWrap: "anywhere" }}>{value}</Code>
      <Button
        size="xs"
        variant="default"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setCopied(true);
          } catch {
            setCopied(false);
          }
        }}
      >
        {copied ? "Copied" : "Copy"}
      </Button>
    </Group>
  );
}

function SecuritySettings() {
  const health = useIntegrationHealth();
  return (
    <Stack gap="md">
      <Text>
        {health.data?.googleOnly
          ? "Google-only sign-in is enabled for this workspace. Password sign-in and recovery are unavailable."
          : health.data?.googleSignup
            ? "Google sign-in is available to workspace members. New users can request access with Google."
            : health.data?.googleConfigured
              ? "Google single sign-on is configured for the Docmost owner. Other users continue to use native sign-in."
              : "Google single sign-on is optional for the Docmost owner when configured. Other users continue to use native sign-in."}
      </Text>
      {health.data?.googleSignup && (
        <Text size="sm" c="dimmed">
          Matching invited users can join directly. Other new users require
          owner approval.
        </Text>
      )}
      {health.isPending ? (
        <Loader size="sm" />
      ) : health.isError ? (
        <Alert color="red">{integrationError(health.error)}</Alert>
      ) : health.data?.googleConfigured ? (
        <Button
          component="a"
          href="/integrations/google/login"
          variant="default"
        >
          Continue with Google
        </Button>
      ) : (
        <Alert color="yellow">
          {health.data?.googleOnly
            ? "Google-only sign-in is enabled, but Google SSO is not configured. Password sign-in is unavailable."
            : "Google SSO is not configured."}
        </Alert>
      )}
      <Text fw={500}>Authorized redirect URI</Text>
      <Text c="dimmed" size="sm">
        Register this exact URI on the Google OAuth client.
      </Text>
      <Endpoint
        value={`${window.location.origin}/integrations/google/callback`}
      />
      {health.data?.googleSignup && <GoogleAccessRequests />}
    </Stack>
  );
}

function GoogleAccessRequests() {
  const requests = useQuery({
    queryKey: ["community-google-access-requests"],
    queryFn: getGoogleAccessRequests,
    retry: false,
  });
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const decide = async (id: string, decision: "approve" | "reject") => {
    setBusy(id);
    setError("");
    try {
      await decideGoogleAccessRequest(id, decision);
      await requests.refetch();
    } catch (err) {
      setError(integrationError(err));
    } finally {
      setBusy("");
    }
  };
  return (
    <Stack gap="sm">
      <Title order={3}>Google access requests</Title>
      <Alert color="yellow">
        Approving a request gives ordinary member access through the workspace’s
        default group.
      </Alert>
      {error && <Alert color="red">{error}</Alert>}
      {requests.isPending ? (
        <Loader size="sm" aria-label="Loading Google access requests" />
      ) : requests.isError ? (
        <Alert color="red">
          <Group justify="space-between">
            <Text>{integrationError(requests.error)}</Text>
            <Button
              size="xs"
              variant="light"
              onClick={() => void requests.refetch()}
            >
              Retry
            </Button>
          </Group>
        </Alert>
      ) : (
        <Table>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Name</Table.Th>
              <Table.Th>Email</Table.Th>
              <Table.Th>Requested</Table.Th>
              <Table.Th>Actions</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {requests.data?.items.length ? (
              requests.data.items.map((item) => (
                <Table.Tr key={item.id}>
                  <Table.Td>{item.name || "—"}</Table.Td>
                  <Table.Td>{item.email}</Table.Td>
                  <Table.Td>{formatRequestDate(item.createdAt)}</Table.Td>
                  <Table.Td>
                    <Group gap="xs">
                      <Button
                        size="xs"
                        loading={busy === item.id}
                        disabled={!!busy}
                        onClick={() => void decide(item.id, "approve")}
                      >
                        Approve
                      </Button>
                      <Button
                        size="xs"
                        variant="subtle"
                        color="red"
                        disabled={!!busy}
                        onClick={() => void decide(item.id, "reject")}
                      >
                        Reject
                      </Button>
                    </Group>
                  </Table.Td>
                </Table.Tr>
              ))
            ) : (
              <Table.Tr>
                <Table.Td colSpan={4}>
                  No pending Google access requests.
                </Table.Td>
              </Table.Tr>
            )}
          </Table.Tbody>
        </Table>
      )}
    </Stack>
  );
}

function formatRequestDate(value: string | number) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
}

function KeysSettings() {
  const keys = useQuery({
    queryKey: ["community-api-keys"],
    queryFn: getApiKeys,
    retry: false,
  });
  const [opened, setOpened] = useState(false);
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState("read");
  const [key, setKey] = useState("");
  const [revoke, setRevoke] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await createApiKey(name.trim(), scopes);
      setKey(result.key);
      setOpened(false);
      setName("");
      setScopes("read");
      await keys.refetch();
    } catch (err) {
      setError(integrationError(err));
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    setBusy(true);
    setError("");
    try {
      await revokeApiKey(revoke);
      setRevoke("");
      await keys.refetch();
    } catch (err) {
      setError(integrationError(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Stack gap="md">
      <Text c="dimmed">
        Create owner-scoped keys for API and MCP access. Read keys can list,
        search and read; write keys can also create and update pages.
      </Text>
      <Group>
        <Button
          onClick={() => {
            setError("");
            setOpened(true);
          }}
        >
          Create API key
        </Button>
      </Group>
      {error && <Alert color="red">{error}</Alert>}
      {key && (
        <Alert color="blue" title="Copy this key now; it is shown only once">
          <Code style={{ overflowWrap: "anywhere" }}>{key}</Code>
          <Group mt="xs">
            <Button
              size="xs"
              variant="default"
              onClick={() => void navigator.clipboard.writeText(key)}
            >
              Copy key
            </Button>
          </Group>
        </Alert>
      )}
      {keys.isPending ? (
        <Loader size="sm" />
      ) : keys.isError ? (
        <Alert color="red">{integrationError(keys.error)}</Alert>
      ) : (
        <Table>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Name</Table.Th>
              <Table.Th>Scopes</Table.Th>
              <Table.Th>Actions</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {keys.data?.length ? (
              keys.data.map((item) => (
                <Table.Tr key={item.name}>
                  <Table.Td>{item.name}</Table.Td>
                  <Table.Td>{item.scopes}</Table.Td>
                  <Table.Td>
                    <Button
                      size="xs"
                      variant="subtle"
                      color="red"
                      onClick={() => {
                        setError("");
                        setRevoke(item.name);
                      }}
                    >
                      Revoke
                    </Button>
                  </Table.Td>
                </Table.Tr>
              ))
            ) : (
              <Table.Tr>
                <Table.Td colSpan={3}>No API keys yet.</Table.Td>
              </Table.Tr>
            )}
          </Table.Tbody>
        </Table>
      )}
      <Text fw={500}>API endpoint</Text>
      <Text size="sm" c="dimmed">
        Send your key as Authorization: Bearer YOUR_KEY.
      </Text>
      <Endpoint value={`${window.location.origin}/api/gateway`} />
      <Modal
        opened={opened}
        onClose={() => setOpened(false)}
        title="Create API key"
      >
        <form onSubmit={create}>
          <Stack>
            <TextInput
              label="Name"
              value={name}
              onChange={(event) => setName(event.currentTarget.value)}
              required
            />
            <Select
              label="Scopes"
              value={scopes}
              onChange={(value) => setScopes(value || "read")}
              data={[
                { value: "read", label: "Read only" },
                { value: "read,write", label: "Read and write" },
              ]}
              allowDeselect={false}
            />
            {error && <Alert color="red">{error}</Alert>}
            <Group justify="flex-end">
              <Button variant="default" onClick={() => setOpened(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={busy} disabled={!name.trim()}>
                Create key
              </Button>
            </Group>
          </Stack>
        </form>
      </Modal>
      <Modal
        opened={!!revoke}
        onClose={() => setRevoke("")}
        title="Revoke API key"
      >
        <Stack>
          <Text>
            Revoking {revoke} immediately disables it for API and MCP access.
          </Text>
          {error && <Alert color="red">{error}</Alert>}
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setRevoke("")}>
              Cancel
            </Button>
            <Button color="red" loading={busy} onClick={remove}>
              Revoke key
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  );
}

function McpSettings() {
  return (
    <Stack gap="md">
      <Text c="dimmed">
        Streamable HTTP with stateless JSON-RPC. SSE streaming is not required.
      </Text>
      <Text fw={500}>MCP endpoint</Text>
      <Endpoint value={`${window.location.origin}/mcp`} />
      <Text fw={500}>Authentication</Text>
      <Text size="sm">
        When MCP OAuth is enabled on the server, public native clients can
        sign in to Docmost without an API key. Read access is the default; write
        access requires explicit consent. Otherwise, use an owner API key as{" "}
        <Code>Authorization: Bearer YOUR_KEY</Code>. The key’s scopes determine
        which tools are available.
      </Text>
      <Anchor component={Link} to="/settings/api-keys">
        Manage API keys
      </Anchor>
      <Text fw={500}>Available tools</Text>
      <Text size="sm">
        <Code>list_spaces</Code>, <Code>search_pages</Code>,{" "}
        <Code>get_page</Code>, and for write access, <Code>create_page</Code> and{" "}
        <Code>update_page</Code>.
      </Text>
    </Stack>
  );
}
