import { useEffect, useRef, useState } from "react";
import {
  Alert,
  Button,
  Group,
  Select,
  Stack,
  Text,
  Textarea,
} from "@mantine/core";
import { useSetAtom } from "jotai";
import type { Editor } from "@tiptap/core";
import { DOMParser } from "@tiptap/pm/model";
import { markdownToHtml } from "@docmost/editor-ext";
import DOMPurify from "dompurify";
import { showAiMenuAtom } from "@/features/editor/atoms/editor-atoms";
import { asideStateAtom } from "@/components/layouts/global/hooks/atoms/sidebar-atom";
import {
  aiEditor,
  aiError,
  aiPageSelection,
  canReplaceAiSelection,
  type AiAction,
} from "./ai-service";
import { useAiOptions } from "./use-ai-options";

const actions: { value: AiAction; label: string }[] = [
  { value: "improve_writing", label: "Improve writing" },
  { value: "fix_spelling_grammar", label: "Fix spelling and grammar" },
  { value: "make_shorter", label: "Make shorter" },
  { value: "make_longer", label: "Make longer" },
  { value: "simplify", label: "Simplify" },
  { value: "change_tone", label: "Change tone" },
  { value: "summarize", label: "Summarize" },
  { value: "explain", label: "Explain" },
  { value: "continue_writing", label: "Continue writing" },
  { value: "translate", label: "Translate" },
  { value: "custom", label: "Custom instructions" },
];

type Selection = ReturnType<typeof aiPageSelection>;
const sameSelection = (a: Selection | null, b: Selection) =>
  !!a && a.from === b.from && a.to === b.to && a.text === b.text;

export function EditorAiMenu({ editor }: { editor: Editor }) {
  const setOpen = useSetAtom(showAiMenuAtom);
  const setAside = useSetAtom(asideStateAtom);
  const options = useAiOptions();
  const [selection, setSelection] = useState<Selection>(() =>
    aiPageSelection(editor),
  );
  const selectionRef = useRef(selection);
  const [action, setAction] = useState<AiAction>("improve_writing");
  const [prompt, setPrompt] = useState("");
  const [result, setResult] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const generation = useRef(0);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    const update = () => {
      if (editor.isDestroyed) return;
      const next = aiPageSelection(editor);
      if (sameSelection(selectionRef.current, next)) return;
      generation.current++;
      selectionRef.current = next;
      setSelection(next);
      setResult("");
      setError("");
      setPending(false);
    };
    update();
    editor.on("selectionUpdate", update);
    editor.on("transaction", update);
    return () => {
      mounted.current = false;
      generation.current++;
      editor.off("selectionUpdate", update);
      editor.off("transaction", update);
    };
  }, [editor]);

  const close = () => {
    generation.current++;
    setOpen(false);
    setAside((state) => ({ ...state, isAsideOpen: false }));
  };
  const resetResult = () => {
    generation.current++;
    setResult("");
    setError("");
    setPending(false);
  };
  const generate = async () => {
    const selected = selectionRef.current;
    if (!selected?.text || pending || !canReplaceAiSelection(editor, selected))
      return;
    const current = ++generation.current;
    setPending(true);
    setError("");
    setResult("");
    const active = () =>
      mounted.current &&
      generation.current === current &&
      sameSelection(selectionRef.current, aiPageSelection(editor)) &&
      canReplaceAiSelection(editor, selected);
    try {
      const response = await aiEditor(action, selected.text, prompt);
      if (active()) setResult(response.content);
    } catch (err) {
      if (active()) setError(aiError(err));
    } finally {
      if (active()) setPending(false);
    }
  };
  const replace = async () => {
    const selected = selectionRef.current;
    if (!selected || !result || !canReplaceAiSelection(editor, selected)) {
      setError(
        "The selection changed. Select the original text again before replacing it.",
      );
      return;
    }
    const current = generation.current;
    const active = () =>
      mounted.current &&
      generation.current === current &&
      sameSelection(selectionRef.current, aiPageSelection(editor)) &&
      canReplaceAiSelection(editor, selected);
    try {
      const wrapper = document.createElement("div");
      wrapper.innerHTML = DOMPurify.sanitize(await markdownToHtml(result));
      if (!active()) return;
      const slice = DOMParser.fromSchema(editor.schema).parseSlice(wrapper, {
        preserveWhitespace: "full",
      });
      if (
        !editor
          .chain()
          .focus()
          .setTextSelection({ from: selected.from, to: selected.to })
          .command(({ tr }) => {
            tr.replaceSelection(slice);
            return true;
          })
          .run()
      ) {
        setError("Could not replace the selection.");
        return;
      }
      close();
    } catch (err) {
      if (active()) setError(aiError(err));
    }
  };
  const needsPrompt = ["change_tone", "translate", "custom"].includes(action);
  return (
    <Stack gap="xs" aria-label="AI editor">
      <Group justify="space-between">
        <Text fw={600}>AI editor</Text>
        <Button size="compact-xs" variant="subtle" onClick={close}>
          Close
        </Button>
      </Group>
      {options.isError ? (
        <Alert color="red">{aiError(options.error)}</Alert>
      ) : !options.data?.editor ? (
        <Text size="sm" c="dimmed">
          AI editor is unavailable or disabled.
        </Text>
      ) : !selection.text ? (
        <Text size="sm" c="dimmed">
          Select text in the document first.
        </Text>
      ) : (
        <>
          <Text size="xs" c="dimmed">
            {selection.text.length} selected characters
          </Text>
          <Select
            label="Action"
            data={actions}
            value={action}
            onChange={(value) => {
              resetResult();
              setAction((value || "improve_writing") as AiAction);
            }}
            allowDeselect={false}
          />
          {needsPrompt && (
            <Textarea
              label="Instructions"
              value={prompt}
              onChange={(event) => {
                resetResult();
                setPrompt(event.currentTarget.value);
              }}
              maxLength={4000}
            />
          )}
          <Button
            size="xs"
            onClick={generate}
            loading={pending}
            disabled={needsPrompt && !prompt.trim()}
          >
            Generate
          </Button>
          {result && (
            <>
              <Textarea
                label="Preview"
                value={result}
                readOnly
                autosize
                minRows={3}
                maxRows={10}
              />
              <Button size="xs" onClick={replace}>
                Replace selection
              </Button>
            </>
          )}
        </>
      )}
      {error && <Alert color="red">{error}</Alert>}
    </Stack>
  );
}
