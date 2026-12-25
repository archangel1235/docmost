import { useAtomValue, useSetAtom } from "jotai";
import { useTranslation } from "react-i18next";
import { workspaceAtom } from "@/features/user/atoms/current-user-atom.ts";
import { ChatInput } from "@/features/ai/chat-input";
import { aiChatDraftsAtom, aiChatScope, asideStateAtom } from "@/components/layouts/global/hooks/atoms/sidebar-atom";
type ChatAttachment = { id: string; [key: string]: any }; type PageMention = { id: string; [key: string]: any };
import classes from "./home-ai-prompt.module.css";
import { useAiOptions } from "@/features/ai/use-ai-options";

export type HomeAiPromptInitialState = {
  initialContent: string;
  initialMentions: PageMention[];
  initialAttachments: ChatAttachment[];
};

export default function HomeAiPrompt() {
  const { t } = useTranslation();
  const setAside = useSetAtom(asideStateAtom);
  const setDrafts = useSetAtom(aiChatDraftsAtom);
  const workspace = useAtomValue(workspaceAtom);
  const { data: aiOptions } = useAiOptions();

  const aiChatEnabled = aiOptions?.chat === true;
  if (!aiChatEnabled) return null;

  const handleSend = (
    content: string,
    _mentions: PageMention[],
    attachments: ChatAttachment[],
  ) => {
    if (!content.trim() && attachments.length === 0) return;
    setDrafts((drafts) => ({ ...drafts, [aiChatScope()]: content }));
    setAside({ tab: "chat", isAsideOpen: true });
  };

  return (
    <div className={classes.wrapper}>
      <h1 className={classes.heading}>
        {t("Welcome to {{name}}", { name: workspace?.name ?? "Docmost" })}
      </h1>
      <div className={classes.subtitle}>
        {t("Ask anything or search your workspace")}
      </div>

      <div className={classes.inputContainer}>
        <ChatInput
          isStreaming={false}
          onSend={handleSend}
          onStop={() => {}}
          placeholder={t("Ask anything...")}
          autofocus={false}
        />
      </div>
    </div>
  );
}
