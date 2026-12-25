import { z } from "zod/v4";
import { useForm } from "@mantine/form";
import { zod4Resolver } from "mantine-form-zod-resolver";
import useAuth from "@/features/auth/hooks/use-auth";
import {
  Container,
  Title,
  TextInput,
  Button,
  PasswordInput,
  Box,
  Anchor,
  Group,
  Loader,
  Alert,
} from "@mantine/core";
import classes from "./auth.module.css";
import { useRedirectIfAuthenticated } from "@/features/auth/hooks/use-redirect-if-authenticated.ts";
import { Link, useSearchParams } from "react-router-dom";
import APP_ROUTE from "@/lib/app-route.ts";
import { useTranslation } from "react-i18next";
import { GoogleSignIn } from "@/features/community/google-sign-in";
import { Error404 } from "@/components/ui/error-404.tsx";
import React from "react";
import { AuthLayout } from "./auth-layout.tsx";
import { AuthAvailability } from "./google-only-auth";
import { useGoogleOnlyAuth } from "../hooks/use-google-only-auth";

const formSchema = z.object({
  email: z
    .email()
    .min(1, { message: "email is required" }),
  password: z.string().min(1, { message: "Password is required" }),
});
type FormValues = z.infer<typeof formSchema>;

export function LoginForm() {
  const { t } = useTranslation();
  const { signIn, isLoading } = useAuth();
  useRedirectIfAuthenticated();
  const { googleOnly, passwordAllowed, workspace, health, notFound, unavailable } = useGoogleOnlyAuth();
  const [searchParams] = useSearchParams();
  const googleState = searchParams.get("google");
  const signupCallback = googleState === "pending" || googleState === "signup-required";

  const form = useForm<FormValues>({
    validate: zod4Resolver(formSchema),
    initialValues: {
      email: "",
      password: "",
    },
  });

  async function onSubmit(data: FormValues) {
    await signIn(data);
  }

  function handleValidationFailure(errors: Record<string, unknown>) {
    const firstInvalidId = Object.keys(errors)[0];
    if (firstInvalidId) {
      document.getElementById(firstInvalidId)?.focus();
    }
  }

  if (notFound && !health.isPending && !health.isLoading) {
    return <Error404 />;
  }

  return (
    <AuthLayout>
      <Container size={420} className={classes.container}>
        <Box p="xl" className={classes.containerBox}>
          <Title order={1} size="h2" ta="center" fw={500} mb="md">
            {t("Login")}
          </Title>

          {googleState === "pending" && (
            <Alert color="yellow" title="Access is not available yet" mb="md">
              Your Google access request is pending owner approval. You can sign
              in with Google after approval.
            </Alert>
          )}
          {googleState === "signup-required" && (
            <Alert color="yellow" title="Google signup is required" mb="md">
              Use Sign up with Google to request access. Matching invited users
              can join directly; otherwise, the workspace owner must approve
              your request. If signup is unavailable, contact the workspace owner.
            </Alert>
          )}

          {(((workspace.isPending || workspace.isLoading) && !googleOnly) || (notFound && (health.isPending || health.isLoading))) && (
            <Loader size="sm" aria-label="Loading sign-in options" />
          )}

          {(googleOnly || (!workspace.isPending && !workspace.isLoading)) && (
            <GoogleSignIn googleOnly={googleOnly} showDivider={passwordAllowed && !signupCallback} />
          )}

          {unavailable && (
            <AuthAvailability onRetry={() => void workspace.refetch()} />
          )}

          {passwordAllowed && !signupCallback && (
            <>
              <form onSubmit={form.onSubmit(onSubmit, handleValidationFailure)}>
                <TextInput
                  id="email"
                  type="email"
                  label={t("Email")}
                  placeholder="email@example.com"
                  variant="filled"
                  autoComplete="email"
                  errorProps={{ role: "alert" }}
                  {...form.getInputProps("email")}
                />

                <PasswordInput
                  id="password"
                  label={t("Password")}
                  placeholder={t("Your password")}
                  variant="filled"
                  mt="md"
                  autoComplete="current-password"
                  errorProps={{ role: "alert" }}
                  visibilityToggleButtonProps={{
                    "aria-label": t("Toggle password visibility"),
                    "aria-hidden": false,
                    tabIndex: 0,
                  }}
                  {...form.getInputProps("password")}
                />

                <Group justify="flex-end" mt="sm">
                  <Anchor
                    to={APP_ROUTE.AUTH.FORGOT_PASSWORD}
                    component={Link}
                    underline="never"
                    size="sm"
                  >
                    {t("Forgot your password?")}
                  </Anchor>
                </Group>

                <Button type="submit" fullWidth mt="md" loading={isLoading}>
                  {t("Sign In")}
                </Button>
              </form>
            </>
          )}
        </Box>
      </Container>
    </AuthLayout>
  );
}
