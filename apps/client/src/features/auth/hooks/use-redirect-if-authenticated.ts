import { useEffect } from "react";
import useCurrentUser from "@/features/user/hooks/use-current-user.ts";
import { getPostLoginRedirect, mcpOAuthConsentFlow } from "@/lib/app-route.ts";
import { useNavigate } from "react-router-dom";

export function useRedirectIfAuthenticated() {
  const { data, isLoading } = useCurrentUser();
  const navigate = useNavigate();

  useEffect(() => {
    if (data && data?.user) {
      const target = getPostLoginRedirect();
      if (mcpOAuthConsentFlow(target)) window.location.assign(target);
      else navigate(target);
    }
  }, [isLoading, data]);
}
