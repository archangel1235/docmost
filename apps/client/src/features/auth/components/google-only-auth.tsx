import { Alert, Button, Container, Loader, Stack } from "@mantine/core";
import { Navigate } from "react-router-dom";
import { AuthLayout } from "./auth-layout";
import { useGoogleOnlyAuth } from "../hooks/use-google-only-auth";

export function AuthAvailability({ onRetry }: { onRetry?: () => void }) {
  return (
    <Alert color="yellow" title="Sign-in is unavailable">
      <Stack gap="sm">
        <span>
          We couldn’t verify the sign-in options for this workspace. Please try
          again or contact your workspace administrator.
        </span>
        {onRetry && (
          <Button variant="light" size="xs" onClick={onRetry}>
            Retry
          </Button>
        )}
      </Stack>
    </Alert>
  );
}

export function GoogleOnlyAuthGate({
  children,
  allowInvitation = false,
}: {
  children: React.ReactNode;
  allowInvitation?: boolean;
}) {
  const { googleOnly, workspace, unavailable } = useGoogleOnlyAuth();
  if (googleOnly && !allowInvitation) return <Navigate to="/login" replace />;
  if (workspace.isPending || workspace.isLoading)
    return (
      <AuthLayout>
        <Container size={420}>
          <Loader size="sm" aria-label="Loading sign-in options" />
        </Container>
      </AuthLayout>
    );
  if (unavailable)
    return (
      <AuthLayout>
        <Container size={420}>
          <AuthAvailability onRetry={() => void workspace.refetch()} />
        </Container>
      </AuthLayout>
    );
  return children;
}
