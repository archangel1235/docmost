import { useQuery } from "@tanstack/react-query";
import {
  getHealth,
  getPersonalSpace,
  getTemplates,
  getWorkspaceOptions,
} from "./integration-service";

export const workspaceOptionsKey = ["community-workspace-options"];
export const personalSpaceKey = ["community-personal-space"];
export const templatesKey = ["community-templates"];
export const healthKey = ["community-integration-health"];
export const useWorkspaceOptions = () =>
  useQuery({
    queryKey: workspaceOptionsKey,
    queryFn: getWorkspaceOptions,
    retry: false,
  });
export const useIntegrationHealth = () =>
  useQuery({ queryKey: healthKey, queryFn: getHealth, retry: false });
export const useNativePersonalSpace = (enabled = true) =>
  useQuery({
    queryKey: personalSpaceKey,
    queryFn: getPersonalSpace,
    enabled,
    retry: false,
  });
export const useNativeTemplates = (enabled = true) =>
  useQuery({
    queryKey: templatesKey,
    queryFn: getTemplates,
    enabled,
    retry: false,
  });
