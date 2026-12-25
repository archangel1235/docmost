import { useEffect, useRef, useState } from "react";
import {
  ActionIcon,
  Alert,
  Badge,
  Box,
  Button,
  Group,
  Loader,
  Paper,
  ScrollArea,
  Stack,
  Text,
  Textarea,
  Title,
  Tooltip,
} from "@mantine/core";
import {
  IconMessage,
  IconSend,
  IconSparkles,
  IconTrash,
  IconX,
} from "@tabler/icons-react";
import { useLocation } from "react-router-dom";
import { useAtom, useSetAtom } from "jotai";
import {
  aiChatDraftsAtom,
  aiChatScope,
  asideStateAtom,
} from "@/components/layouts/global/hooks/atoms/sidebar-atom";
import { useAiOptions } from "./use-ai-options";
import { useCurrentAiPage } from "./use-current-ai-page";
import {
  aiChat,
  aiError,
  aiHistory,
  aiSourceUrl,
  clearAiHistory,
  type AiMessage,
  type AiSource,
} from "./ai-service";

export function AiSources({ sources }: { sources?: AiSource[] }) {
  if (!sources?.length) return null;
  return (
    <Group gap={6} mt={4}>
      {sources.map((source, index) => {
        const url = aiSourceUrl(source);
        return (
          <Badge
            key={source.pageId || index}
            component={url ? "a" : "span"}
            href={url}
            variant="light"
            size="sm"
            style={{ textTransform: "none" }}
          >{`[${index + 1}] ${source.title}`}</Badge>
        );
      })}
    </Group>
  );
}

export function AiChatPanel({ document = false }: { document?: boolean }) {
  const { page, isPending, isError } = useCurrentAiPage();
  const setAside = useSetAtom(asideStateAtom);
  if (document && !page?.id)
    return (
      <Stack gap="sm">
        <Group justify="flex-end">
          <ActionIcon
            variant="subtle"
            color="gray"
            aria-label="Close"
            onClick={() =>
              setAside((state) => ({ ...state, isAsideOpen: false }))
            }
          >
            <IconX size={17} />
          </ActionIcon>
        </Group>
        {isPending ? (
          <Loader size="sm" aria-label="Loading document" />
        ) : (
          <Alert color={isError ? "red" : "gray"}>
            This document is unavailable.
          </Alert>
        )}
      </Stack>
    );
  return (
    <ChatConversation
      key={document ? page?.id : "workspace"}
      pageId={document ? page?.id : undefined}
      spaceId={document ? page?.spaceId : undefined}
    />
  );
}

export function ChatConversation({
  pageId,
  spaceId,
  initialContent = "",
  onClose,
}: {
  pageId?: string;
  spaceId?: string;
  initialContent?: string;
  onClose?: () => void;
}) {
  const options = useAiOptions();
  const setAside = useSetAtom(asideStateAtom);
  const [drafts, setDrafts] = useAtom(aiChatDraftsAtom);
  const scope = aiChatScope(pageId);
  const input = drafts[scope] ?? "";
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [pending, setPending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const generation = useRef(0);
  const historyGeneration = useRef(0);
  const busy = useRef(false);
  const draft = useRef(input);
  draft.current = input;

  const setInput = (value: string) =>
    setDrafts((current) => ({ ...current, [scope]: value }));
  useEffect(() => {
    if (initialContent)
      setDrafts((current) =>
        current[scope] ? current : { ...current, [scope]: initialContent },
      );
  }, [initialContent, scope, setDrafts]);

  useEffect(() => {
    const current = ++generation.current;
    const history = ++historyGeneration.current;
    busy.current = false;
    setMessages([]);
    setError("");
    setPending(false);
    setClearing(false);
    setLoading(true);
    aiHistory(pageId)
      .then((data) => {
        if (
          generation.current === current &&
          historyGeneration.current === history
        )
          setMessages(data.messages || []);
      })
      .catch((err) => {
        if (
          generation.current === current &&
          historyGeneration.current === history
        )
          setError(aiError(err));
      })
      .finally(() => {
        if (
          generation.current === current &&
          historyGeneration.current === history
        )
          setLoading(false);
      });
    return () => {
      generation.current++;
      historyGeneration.current++;
      busy.current = false;
    };
  }, [pageId]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [messages, pending]);

  const send = async () => {
    const rawDraft = draft.current;
    const value = rawDraft.trim();
    if (
      !value ||
      busy.current ||
      loading ||
      clearing ||
      options.data?.chat !== true
    )
      return;
    const current = generation.current;
    const active = () => generation.current === current;
    busy.current = true;
    setError("");
    setPending(true);
    const message: AiMessage = { role: "user", content: value };
    setMessages((items) => [...items, message]);
    try {
      const response = await aiChat(value, pageId, spaceId);
      if (!active()) return;
      setMessages((items) => [
        ...items,
        {
          role: "assistant",
          content: response.content || response.answer || "",
          sources: response.sources,
        },
      ]);
      setDrafts((current) =>
        current[scope] === rawDraft ? { ...current, [scope]: "" } : current,
      );
    } catch (err) {
      if (!active()) return;
      setMessages((items) => items.filter((item) => item !== message));
      setError(aiError(err));
    } finally {
      if (active()) {
        busy.current = false;
        setPending(false);
      }
    }
  };

  const clear = async () => {
    if (busy.current) return;
    const current = generation.current;
    const history = ++historyGeneration.current;
    const wasLoading = loading;
    busy.current = true;
    setClearing(true);
    setLoading(false);
    try {
      await clearAiHistory(pageId);
      if (generation.current !== current) return;
      setMessages([]);
      setError("");
    } catch (err) {
      if (generation.current === current) {
        setError(aiError(err));
        if (wasLoading) {
          setLoading(true);
          aiHistory(pageId)
            .then((data) => {
              if (
                generation.current === current &&
                historyGeneration.current === history
              )
                setMessages(data.messages || []);
            })
            .catch((historyError) => {
              if (
                generation.current === current &&
                historyGeneration.current === history
              )
                setError(aiError(historyError));
            })
            .finally(() => {
              if (
                generation.current === current &&
                historyGeneration.current === history
              )
                setLoading(false);
            });
        }
      }
    } finally {
      if (generation.current === current) {
        busy.current = false;
        setClearing(false);
      }
    }
  };

  const close = () =>
    onClose
      ? onClose()
      : setAside((state) => ({ ...state, isAsideOpen: false }));
  const enabled = options.data?.chat === true;

  return (
    <Stack gap="sm" style={{ height: "100%", minHeight: 0 }}>
      <Group justify="space-between" wrap="nowrap">
        <Group gap="xs">
          <IconSparkles size={18} />
          <Title order={2} size="h5">
            {pageId ? "Document AI" : "AI chat"}
          </Title>
        </Group>
        <Group gap={2}>
          <Tooltip label="Clear chat">
            <ActionIcon
              variant="subtle"
              color="gray"
              aria-label="Clear chat"
              onClick={clear}
              disabled={pending || clearing}
            >
              <IconTrash size={17} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label="Close">
            <ActionIcon
              variant="subtle"
              color="gray"
              aria-label="Close"
              onClick={close}
            >
              <IconX size={17} />
            </ActionIcon>
          </Tooltip>
        </Group>
      </Group>
      {pageId && (
        <Text size="xs" c="dimmed">
          This conversation is scoped to the current document.
        </Text>
      )}
      {options.isPending && <Loader size="sm" aria-label="Loading AI" />}
      {options.isError && <Alert color="red">{aiError(options.error)}</Alert>}
      {!options.isPending && !options.isError && !enabled && (
        <Text c="dimmed">
          AI chat is unavailable or disabled for this workspace.
        </Text>
      )}
      {error && <Alert color="red">{error}</Alert>}
      <ScrollArea style={{ flex: 1, minHeight: 100 }} scrollbarSize={5}>
        <Stack gap="sm" p={2}>
          {loading && <Loader size="sm" aria-label="Loading chat history" />}
          {!loading && !messages.length && (
            <Text c="dimmed" size="sm">
              <IconMessage size={16} /> Ask a question about{" "}
              {pageId ? "this document" : "your workspace"}.
            </Text>
          )}
          {messages.map((message, index) => (
            <Paper
              key={index}
              p="sm"
              radius="md"
              withBorder={message.role === "assistant"}
              bg={
                message.role === "user"
                  ? "var(--mantine-color-default-hover)"
                  : undefined
              }
            >
              <Text size="xs" fw={700} mb={4}>
                {message.role === "user" ? "You" : "AI"}
              </Text>
              <Text
                size="sm"
                style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
              >
                {message.content}
              </Text>
              <AiSources sources={message.sources} />
            </Paper>
          ))}
          {pending && (
            <Group gap="xs">
              <Loader size="xs" />
              <Text size="sm" c="dimmed">
                Thinking…
              </Text>
            </Group>
          )}
          <div ref={end} />
        </Stack>
      </ScrollArea>
      {enabled && (
        <Box>
          <Textarea
            aria-label="Message AI"
            placeholder="Ask a question…"
            autosize
            minRows={2}
            maxRows={5}
            maxLength={4000}
            value={input}
            onChange={(event) => setInput(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                void send();
              }
            }}
          />
          <Group justify="flex-end" mt="xs">
            <Button
              size="xs"
              leftSection={<IconSend size={14} />}
              onClick={send}
              loading={pending}
              disabled={!input.trim() || loading || clearing}
            >
              Send
            </Button>
          </Group>
        </Box>
      )}
    </Stack>
  );
}

export default function AiChatPage() {
  const { state } = useLocation();
  return (
    <Box
      p="md"
      style={{
        maxWidth: 850,
        margin: "0 auto",
        height: "calc(100dvh - 100px)",
      }}
    >
      <ChatConversation
        initialContent={
          typeof state?.initialContent === "string" ? state.initialContent : ""
        }
      />
    </Box>
  );
}
