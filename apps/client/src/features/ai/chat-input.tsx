import { useState } from "react";
import { Button, Group, Textarea } from "@mantine/core";

export function ChatInput({
  onSend,
  placeholder,
  autofocus,
}: {
  onSend: (value: string, mentions: any[], attachments: any[]) => void;
  isStreaming?: boolean;
  onStop?: () => void;
  placeholder?: string;
  autofocus?: boolean;
}) {
  const [value, setValue] = useState("");
  return (
    <>
      <Textarea
        autoFocus={autofocus}
        aria-label="Ask AI"
        placeholder={placeholder}
        value={value}
        onChange={(event) => setValue(event.currentTarget.value)}
        maxLength={4000}
        onKeyDown={(event) => {
          if (
            event.key === "Enter" &&
            (event.ctrlKey || event.metaKey) &&
            value.trim()
          ) {
            event.preventDefault();
            onSend(value, [], []);
          }
        }}
      />
      <Group justify="flex-end" mt="xs">
        <Button
          size="xs"
          disabled={!value.trim()}
          onClick={() => onSend(value, [], [])}
        >
          Send
        </Button>
      </Group>
    </>
  );
}
