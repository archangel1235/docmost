import { useEffect, useRef, useState } from "react";
import {
  Alert,
  Button,
  Group,
  Loader,
  Modal,
  Select,
  Stack,
  Table,
  Text,
  Textarea,
  TextInput,
  Title,
} from "@mantine/core";
import { useNavigate, useParams } from "react-router-dom";
import { buildPageUrl } from "@/features/page/page.utils";
import { getSpaceUrl } from "@/lib/config";
import {
  deleteTemplate,
  getTemplate,
  integrationError,
  saveTemplate,
  useTemplate as createPageFromTemplate,
  type Template,
} from "./integration-service";
import { useNativeTemplates } from "./use-integrations";

const editable = (
  space: { membership?: { role?: string } } | undefined,
  enabled: boolean,
) =>
  space?.membership?.role === "admin" ||
  (space?.membership?.role === "writer" && enabled);

export function TemplatePickerModal({
  opened,
  onClose,
  initialSpaceId,
  onUse,
}: {
  opened: boolean;
  onClose: () => void;
  initialSpaceId?: string;
  onUse?: (template: Template) => Promise<boolean>;
}) {
  const templates = useNativeTemplates(opened);
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const [pending, setPending] = useState("");
  const items =
    templates.data?.items.filter(
      (item) =>
        (!initialSpaceId || item.space_id === initialSpaceId) &&
        ["admin", "writer"].includes(
          templates.data?.spaces.find((space) => space.id === item.space_id)
            ?.membership?.role || "",
        ),
    ) ?? [];
  const handleUse = async (item: Template) => {
    setPending(item.id);
    setError("");
    try {
      if (onUse) {
        if (await onUse(item)) onClose();
      } else {
        const result = await createPageFromTemplate(item.id);
        onClose();
        navigate(
          result.page?.slugId
            ? buildPageUrl(
                result.space.slug,
                result.page.slugId,
                result.page.title,
              )
            : getSpaceUrl(result.space.slug),
        );
      }
    } catch (err) {
      setError(integrationError(err));
    } finally {
      setPending("");
    }
  };
  return (
    <Modal opened={opened} onClose={onClose} title="Templates">
      <Stack gap="sm">
        {templates.isPending ? (
          <Loader size="sm" />
        ) : templates.isError ? (
          <Alert color="red">{integrationError(templates.error)}</Alert>
        ) : !items.length ? (
          <Text c="dimmed">No templates in this space.</Text>
        ) : (
          items.map((item) => (
            <Group key={item.id} justify="space-between">
              <Text>{item.title}</Text>
              <Button
                size="xs"
                loading={pending === item.id}
                disabled={!!pending}
                onClick={() => void handleUse(item)}
              >
                Use template
              </Button>
            </Group>
          ))
        )}
        {error && <Alert color="red">{error}</Alert>}
      </Stack>
    </Modal>
  );
}

export default function Templates() {
  const templates = useNativeTemplates();
  const navigate = useNavigate();
  const { templateId } = useParams();
  const [filter, setFilter] = useState("");
  const [editing, setEditing] = useState<Template | "new" | null>(null);
  const [space, setSpace] = useState("");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [deleting, setDeleting] = useState<Template | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const detailGeneration = useRef(0);
  const spaces = templates.data?.spaces ?? [];
  const items =
    templates.data?.items.filter(
      (item) => !filter || item.space_id === filter,
    ) ?? [];
  const writable = spaces.filter((item) =>
    editable(item, templates.data?.enabled ?? false),
  );
  const open = async (item: Template | "new") => {
    const generation = ++detailGeneration.current;
    setError("");
    setEditing(item);
    if (item === "new") {
      setTitle("");
      setContent("");
      setSpace(filter || writable[0]?.id || "");
      return;
    }
    setTitle(item.title);
    setContent(item.content);
    setSpace(item.space_id);
    try {
      const detail = await getTemplate(item.id);
      if (generation !== detailGeneration.current) return;
      setTitle(detail.title);
      setContent(detail.content);
    } catch (err) {
      if (generation === detailGeneration.current)
        setError(integrationError(err));
    }
  };
  useEffect(() => {
    const item = templates.data?.items.find((entry) => entry.id === templateId);
    if (item) void open(item);
  }, [templateId, templates.data]);
  useEffect(
    () => () => {
      detailGeneration.current++;
    },
    [],
  );
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    setBusy("save");
    setError("");
    try {
      await saveTemplate(
        { spaceId: space, title: title.trim(), content },
        editing === "new" ? undefined : editing.id,
      );
      detailGeneration.current++;
      setEditing(null);
      await templates.refetch();
    } catch (err) {
      setError(integrationError(err));
    } finally {
      setBusy("");
    }
  };
  const remove = async () => {
    if (!deleting) return;
    setBusy("delete");
    setError("");
    try {
      await deleteTemplate(deleting.id);
      setDeleting(null);
      await templates.refetch();
    } catch (err) {
      setError(integrationError(err));
    } finally {
      setBusy("");
    }
  };
  const handleUse = async (item: Template) => {
    setBusy(item.id);
    setError("");
    try {
      const result = await createPageFromTemplate(item.id);
      navigate(
        result.page?.slugId
          ? buildPageUrl(
              result.space.slug,
              result.page.slugId,
              result.page.title,
            )
          : getSpaceUrl(result.space.slug),
      );
    } catch (err) {
      setError(integrationError(err));
    } finally {
      setBusy("");
    }
  };
  return (
    <Stack gap="md" p="md">
      <Title order={2}>Templates</Title>
      <Group justify="space-between">
        <Select
          aria-label="Filter templates by space"
          placeholder="All spaces"
          value={filter || null}
          onChange={(value) => setFilter(value || "")}
          data={spaces.map((item) => ({ value: item.id, label: item.name }))}
          clearable
        />
        <Button disabled={!writable.length} onClick={() => void open("new")}>
          New template
        </Button>
      </Group>
      {error && <Alert color="red">{error}</Alert>}
      {templates.isPending ? (
        <Loader size="sm" />
      ) : templates.isError ? (
        <Alert color="red">{integrationError(templates.error)}</Alert>
      ) : (
        <Table>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Name</Table.Th>
              <Table.Th>Space</Table.Th>
              <Table.Th>Actions</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {items.length ? (
              items.map((item) => {
                const itemSpace = spaces.find(
                  (entry) => entry.id === item.space_id,
                );
                return (
                  <Table.Tr key={item.id}>
                    <Table.Td>{item.title}</Table.Td>
                    <Table.Td>{itemSpace?.name}</Table.Td>
                    <Table.Td>
                      <Group gap="xs">
                        {item.canEdit && (
                          <>
                            <Button
                              size="xs"
                              variant="default"
                              onClick={() => void open(item)}
                            >
                              Edit
                            </Button>
                            <Button
                              size="xs"
                              variant="subtle"
                              color="red"
                              onClick={() => {
                                setError("");
                                setDeleting(item);
                              }}
                            >
                              Delete
                            </Button>
                          </>
                        )}
                        {["admin", "writer"].includes(
                          itemSpace?.membership?.role || "",
                        ) && (
                          <Button
                            size="xs"
                            loading={busy === item.id}
                            disabled={!!busy}
                            onClick={() => void handleUse(item)}
                          >
                            Use template
                          </Button>
                        )}
                      </Group>
                    </Table.Td>
                  </Table.Tr>
                );
              })
            ) : (
              <Table.Tr>
                <Table.Td colSpan={3}>No templates in these spaces.</Table.Td>
              </Table.Tr>
            )}
          </Table.Tbody>
        </Table>
      )}
      <Modal
        opened={!!editing}
        onClose={() => {
          detailGeneration.current++;
          setEditing(null);
        }}
        title={editing === "new" ? "New template" : "Edit template"}
      >
        <form onSubmit={save}>
          <Stack>
            <Select
              label="Space"
              data={writable.map((item) => ({
                value: item.id,
                label: item.name,
              }))}
              value={space}
              onChange={(value) => setSpace(value || "")}
              disabled={editing !== "new"}
              required
            />
            <TextInput
              label="Title"
              value={title}
              onChange={(event) => setTitle(event.currentTarget.value)}
              maxLength={200}
              required
            />
            <Textarea
              label="Content (Markdown)"
              value={content}
              onChange={(event) => setContent(event.currentTarget.value)}
              autosize
              minRows={8}
              maxLength={500000}
            />
            {error && <Alert color="red">{error}</Alert>}
            <Group justify="flex-end">
              <Button variant="default" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                loading={busy === "save"}
                disabled={!title.trim() || !space}
              >
                Save template
              </Button>
            </Group>
          </Stack>
        </form>
      </Modal>
      <Modal
        opened={!!deleting}
        onClose={() => setDeleting(null)}
        title="Delete template"
      >
        <Stack>
          <Text>Delete template “{deleting?.title}”?</Text>
          {error && <Alert color="red">{error}</Alert>}
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button color="red" loading={busy === "delete"} onClick={remove}>
              Delete
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  );
}
