import { FC } from "react";
import { Button } from "@mantine/core";
import { IconSparkles } from "@tabler/icons-react";
import { useSetAtom } from "jotai";
import { useTranslation } from "react-i18next";
import { showAiMenuAtom } from "@/features/editor/atoms/editor-atoms";
import { useAiOptions } from "@/features/ai/use-ai-options";
import { asideStateAtom } from "@/components/layouts/global/hooks/atoms/sidebar-atom";

export const AskAiGroup: FC = () => {
  const { t } = useTranslation();
  const setShowAiMenu = useSetAtom(showAiMenuAtom);
  const setAside = useSetAtom(asideStateAtom);
  const { data: options } = useAiOptions();
  if (!options?.editor) return null;

  return (
    <Button
      variant="subtle"
      color="dark"
      size="xs"
      leftSection={<IconSparkles size={14} />}
      onClick={() => {
        setShowAiMenu(true);
        setAside({ tab: "editor", isAsideOpen: true });
      }}
    >
      {t("Ask AI")}
    </Button>
  );
};
