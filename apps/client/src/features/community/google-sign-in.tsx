import { Alert, Button, Divider, Loader } from "@mantine/core";
import { IconBrandGoogle } from "@tabler/icons-react";
import { useIntegrationHealth } from "./use-integrations";

export function GoogleSignIn({
  googleOnly = false,
  showDivider = true,
}: {
  googleOnly?: boolean;
  showDivider?: boolean;
}) {
  const { data, isPending, isLoading, isError } = useIntegrationHealth();
  if (!googleOnly && !data?.googleConfigured) return null;
  if (googleOnly && (isPending || isLoading))
    return <Loader size="sm" aria-label="Loading Google sign-in" />;
  if (googleOnly && (isError || !data?.googleConfigured))
    return (
      <>
        <Button
          fullWidth
          variant="default"
          disabled
          leftSection={<IconBrandGoogle size={18} />}
        >
          Continue with Google
        </Button>
        <Alert color="yellow" mt="md">
          Google sign-in is unavailable. Please try again later or contact your
          workspace administrator.
        </Alert>
      </>
    );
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
      {showDivider && <Divider my="md" label="or" labelPosition="center" />}
    </>
  );
}
