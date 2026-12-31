import SettingsTitle from "@/components/settings/settings-title.tsx";
import WorkspaceNameForm from "@/features/workspace/components/settings/components/workspace-name-form";
import WorkspaceIcon from "@/features/workspace/components/settings/components/workspace-icon.tsx";
import { useTranslation } from "react-i18next";
import { isBetaPublicSpaces, isCloud } from "@/lib/config.ts";
import { NoopComponent as ManageHostname } from "@/features/community/compat";
import { Divider } from "@mantine/core";
import { WorkspaceOptions } from "@/features/community/workspace-options";
import WorkspaceDefaultPageEditMode from "@/features/workspace/components/settings/components/workspace-default-page-edit-mode.tsx";
import WorkspaceDefaultLanguage from "@/features/workspace/components/settings/components/workspace-default-language.tsx";
import AllowPublicSpaces from "@/features/workspace/components/settings/components/allow-public-spaces.tsx";
import { DocumentTitle } from "@/components/ui/document-title.tsx";
import useUserRole from "@/hooks/use-user-role.tsx";

export default function WorkspaceSettings() {
  const { t } = useTranslation();
  const { isAdmin } = useUserRole();

  return (
    <>
      <DocumentTitle title="Workspace Settings" />
      <SettingsTitle title={t("General")} />
      <WorkspaceIcon />
      <WorkspaceNameForm />

      {isAdmin && (
        <>
          <Divider my="md" />
          <WorkspaceOptions />

          {isBetaPublicSpaces() && (
            <>
              <Divider my="lg" />
              <AllowPublicSpaces />
            </>
          )}

          {isCloud() && (
            <>
              <Divider my="lg" />
              <ManageHostname />
            </>
          )}

          <Divider my="lg" />
          <WorkspaceDefaultLanguage />

          <Divider my="lg" />
          <WorkspaceDefaultPageEditMode />
        </>
      )}
    </>
  );
}
