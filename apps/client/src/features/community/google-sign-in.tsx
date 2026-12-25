import { Button, Divider } from "@mantine/core";
import { IconBrandGoogle } from "@tabler/icons-react";
import { useIntegrationHealth } from "./use-integrations";

export function GoogleSignIn() {
  const { data } = useIntegrationHealth();
  if (!data?.googleConfigured) return null;
  return (
    <>
      <Button
        component="a"
        href="/integrations/google/login"
        fullWidth
        variant="default"
        leftSection={<IconBrandGoogle size={18} />}
      >
        Continue with Google
      </Button>
      <Divider my="md" label="or" labelPosition="center" />
    </>
  );
}
