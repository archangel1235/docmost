import AccountNameForm from "@/features/user/components/account-name-form";
import ChangeEmail from "@/features/user/components/change-email";
import ChangePassword from "@/features/user/components/change-password";
import { Divider } from "@mantine/core";
import AccountAvatar from "@/features/user/components/account-avatar";
import SettingsTitle from "@/components/settings/settings-title.tsx";
import { useTranslation } from "react-i18next";
import { AccountMfaSection } from "@/features/user/components/account-mfa-section";
import SessionList from "@/features/session/components/session-list";
import { DocumentTitle } from "@/components/ui/document-title.tsx";
import { useGoogleOnlyAuth } from "@/features/auth/hooks/use-google-only-auth";
import { Text } from "@mantine/core";

export default function AccountSettings() {
  const { t } = useTranslation();
  const { googleOnly, passwordAllowed } = useGoogleOnlyAuth();

  return (
    <>
      <DocumentTitle title={t("My Profile")} />
      <SettingsTitle title={t("My Profile")} />

      <AccountAvatar />

      <AccountNameForm />

      <Divider my="lg" />

      <ChangeEmail />

      <Divider my="lg" />

      {passwordAllowed && <><ChangePassword /><Divider my="lg" /></>}
      {googleOnly && <><Text size="sm" c="dimmed">Password sign-in is disabled. Use Google to manage your account password.</Text><Divider my="lg" /></>}

      <AccountMfaSection />

      <Divider my="lg" />

      <SessionList />
    </>
  );
}
