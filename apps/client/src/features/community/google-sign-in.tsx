import {
  Alert,
  Anchor,
  Button,
  Divider,
  Loader,
  Stack,
  Text,
} from "@mantine/core";
import { IconBrandGoogle } from "@tabler/icons-react";
import { useIntegrationHealth } from "./use-integrations";
import { mcpOAuthConsentFlow, safeRedirectPath } from "@/lib/app-route";
import { useSearchParams } from "react-router-dom";

export function GoogleSignIn({
  googleOnly = false,
  showDivider = true,
}: {
  googleOnly?: boolean;
  showDivider?: boolean;
}) {
  const { data, isPending, isLoading, isError } = useIntegrationHealth();
  const [params] = useSearchParams();
  const flow = mcpOAuthConsentFlow(safeRedirectPath(params.get("redirect")));
  const loginUrl = flow ? `/integrations/google/login?mcp=${flow}` : "/integrations/google/login";
  const signupUrl = flow ? `${loginUrl}&signup=1` : "/integrations/google/login?signup=1";
  if (!googleOnly && !data?.googleConfigured && !data?.googleSignup)
    return null;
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
        {data?.googleSignup && (
          <Anchor
            href={signupUrl}
            ta="center"
            mt="sm"
          >
            Sign up with Google
          </Anchor>
        )}
      </>
    );
  const signup = data?.googleSignup === true;
  return (
    <>
      <Button
        component="a"
        href={loginUrl}
        fullWidth
        variant="default"
        leftSection={<IconBrandGoogle size={18} />}
      >
        Continue with Google
      </Button>
      {signup && (
        <Stack gap="xs" mt="md">
          <Anchor href={signupUrl} ta="center">
            Sign up with Google
          </Anchor>
          <Text size="sm" c="dimmed" ta="center">
            Matching invited users can join directly. Otherwise, the workspace
            owner must approve your request before you can sign in.
          </Text>
        </Stack>
      )}
      {showDivider && <Divider my="md" label="or" labelPosition="center" />}
    </>
  );
}
