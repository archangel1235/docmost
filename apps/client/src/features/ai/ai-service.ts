export const AI_ROOT = "/integrations/ai-data";

export type AiOptions = {
  search: boolean;
  editor: boolean;
  chat: boolean;
  canManage: boolean;
};
export type AiStatus = {
  configured: boolean;
  deployment: string;
  embeddingDeployment: string;
};
export type AiSource = {
  pageId: string;
  slugId?: string;
  title: string;
  spaceSlug?: string;
  similarity?: number;
};
export type AiMessage = {
  role: "user" | "assistant";
  content: string;
  sources?: AiSource[];
};
export type AiResult = {
  content?: string;
  answer?: string;
  sources?: AiSource[];
};
export type AiAction =
  | "improve_writing"
  | "fix_spelling_grammar"
  | "make_shorter"
  | "make_longer"
  | "simplify"
  | "change_tone"
  | "summarize"
  | "explain"
  | "continue_writing"
  | "translate"
  | "custom";

export async function aiRequest<T>(
  action: string,
  method = "GET",
  body?: object,
): Promise<T> {
  const response = await fetch(`${AI_ROOT}/${action}`, {
    method,
    credentials: "same-origin",
    ...(body
      ? {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  if (!response.ok) {
    let message = `AI request failed (${response.status})`;
    try {
      const data = await response.json();
      if (typeof data.error === "string") message = data.error;
      else if (typeof data.message === "string") message = data.message;
    } catch {
      /* retain HTTP status */
    }
    throw new Error(message);
  }
  return response.json();
}

export const getAiOptions = () => aiRequest<AiOptions>("options");
export const getAiStatus = () => aiRequest<AiStatus>("status");
export const setAiOption = (
  key: "search" | "editor" | "chat",
  enabled: boolean,
) => aiRequest<AiOptions>("options", "POST", { [key]: enabled });
export const aiSearch = (query: string, spaceId?: string) =>
  aiRequest<AiResult>("search", "POST", {
    query,
    ...(spaceId ? { spaceId } : {}),
  });
export const aiChat = (message: string, pageId?: string, spaceId?: string) =>
  aiRequest<AiResult>("chat", "POST", {
    message,
    ...(pageId ? { pageId } : {}),
    ...(spaceId ? { spaceId } : {}),
  });
export const aiEditor = (action: AiAction, content: string, prompt = "") =>
  aiRequest<{ content: string }>("editor", "POST", { action, content, prompt });
export const aiHistory = (pageId?: string) =>
  aiRequest<{ messages: AiMessage[] }>(
    `chat${pageId ? `?pageId=${encodeURIComponent(pageId)}` : ""}`,
  );
export const clearAiHistory = (pageId?: string) =>
  aiRequest<{ cleared: boolean }>(
    `chat${pageId ? `?pageId=${encodeURIComponent(pageId)}` : ""}`,
    "DELETE",
  );

export function aiSourceUrl(source: AiSource) {
  if (!source.slugId) return undefined;
  return source.spaceSlug
    ? `/s/${encodeURIComponent(source.spaceSlug)}/p/${encodeURIComponent(source.slugId)}`
    : `/p/${encodeURIComponent(source.slugId)}`;
}

export function aiError(
  error: unknown,
  fallback = "AI is unavailable. Please try again.",
) {
  return error instanceof Error ? error.message : fallback;
}

export function aiPageSelection(editor: {
  state: {
    selection: { from: number; to: number };
    doc: {
      textBetween: (from: number, to: number, separator: string) => string;
    };
  };
}) {
  const { from, to } = editor.state.selection;
  return {
    from,
    to,
    text: from === to ? "" : editor.state.doc.textBetween(from, to, "\n"),
  };
}

export function canReplaceAiSelection(
  editor: {
    isDestroyed: boolean;
    isEditable: boolean;
    state: {
      selection: { from: number; to: number };
      doc: {
        textBetween: (from: number, to: number, separator: string) => string;
      };
    };
  },
  selection: { from: number; to: number; text: string },
) {
  const current = editor.state.selection;
  if (
    editor.isDestroyed ||
    !editor.isEditable ||
    selection.from >= selection.to ||
    current.from !== selection.from ||
    current.to !== selection.to
  )
    return false;
  return (
    editor.state.doc.textBetween(selection.from, selection.to, "\n") ===
    selection.text
  );
}
