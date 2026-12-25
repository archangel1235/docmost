import { atom } from "jotai";
import { useAtom } from "jotai";
import { currentPageEditModeAtom } from "@/features/editor/atoms/editor-atoms";
import { PageEditMode } from "@/features/user/types/user.types";
import type { ReactNode } from "react";
import { useCallback } from "react";
import { Text } from "@mantine/core";
import { markdownToHtml } from "@docmost/editor-ext";
import DOMPurify from "dompurify";
import { getTemplate } from "./integration-service";

export const Feature = {
  AI: "ai",
  BASES: "bases",
  BASE_TIMELINE: "base_timeline",
  TEMPLATES: "templates",
  PERSONAL_SPACES: "personal_spaces",
  API_KEYS: "api_keys",
  SECURITY_SETTINGS: "security_settings",
  PAGE_VERIFICATION: "page_verification",
  AUDIT_LOGS: "audit_logs",
  ATTACHMENT_INDEXING: "attachment_indexing",
  DOCX_EXPORT: "docx_export",
  PUBLIC_SPACES: "public_spaces",
  GROUP_ACCESS: "group_access",
  ACCESS_OVERVIEW: "access_overview",
  PUBLIC_SPACE_APPEARANCE: "public_space_appearance",
  INTEGRATIONS: "integrations",
  INTEGRATIONS_ADVANCED: "integrations_advanced",
  CONFLUENCE_IMPORT: "confluence_import",
  DOCX_IMPORT: "docx_import",
  PDF_IMPORT: "pdf_import",
} as const;

export const entitlementAtom = atom(
  null as { tier: string; features: string[] } | null,
);
export const unlockedVerifiedPageIdAtom = atom(null as string | null);
export const announcementBannersHeightAtom = atom(0);
export const useHasFeature = (feature: string) =>
  feature === Feature.TEMPLATES || feature === Feature.PERSONAL_SPACES;
export const useUpgradeLabel = () => "Unavailable in this edition";
export function UpgradeBadge(_props: any) {
  return null;
}
export function AnnouncementBanners(_props: any) {
  return null;
}
export function NoopComponent(_props: any) {
  return null;
}
export function Unavailable(_props: any) {
  return <Text c="dimmed">This feature is not available in this edition.</Text>;
}
export function PosthogUser() {
  return null;
}
export function LicenseBar(_props: any) {
  return null;
}
export function useLicenseReminder() {
  return null;
}
export function useTrialEndAction(_enabled?: boolean) {}
export function useTrial() {
  return { isTrial: false, trialDaysLeft: 0, isTrialEnded: false };
}
export function useRedirectToCloudSelect() {}
export function useExportDisabled(_slug?: string) {
  return { exportDisabled: false, exportDisabledLabel: undefined };
}
export function useDisablePrint(_reason?: string) {}
export function usePrintBlockReason() {
  return undefined;
}
export function usePageEditMode(_pageId?: string) {
  const [editMode, setEditMode] = useAtom(currentPageEditModeAtom);
  return {
    editMode,
    changeEditMode: setEditMode,
    isCheckingLock: false,
    isLocked: false,
    verificationUnavailable: false,
    retryVerification: () => {},
    retryingVerification: false,
  };
}
export function usePageSyncPermission(_pageId?: string, editable = false) {
  return useCallback(() => editable, [editable]);
}
export function usePageEditLockCheck(_pageId?: string) {}
export function usePageEditLockSync(_pageId?: string) {}
export function PageVerificationBadge(_props: any) {
  return null;
}
export function PageVerificationMenuItem(_props: any) {
  return null;
}
export function PageVerificationModal(_props: any) {
  return null;
}
export function PageShareModal(_props: any) {
  return null;
}
export function MemberAccessModal(_props: any) {
  return null;
}
export function GroupAccessModal(_props: any) {
  return null;
}
export function MfaSettings(_props: any) {
  return null;
}
export function BaseView(_props: any) {
  return <Unavailable />;
}
export function BasePageView(_props: any) {
  return <Unavailable />;
}
export function BaseTableSkeleton(_props: any) {
  return null;
}
export function useBaseQuery(_id?: string): any {
  return { data: undefined, isLoading: false, isError: false };
}
export function useConvertPageToBaseMutation(): any {
  return { isPending: false, mutate: () => {} };
}
export function getBaseInfo(_id?: any): Promise<any> {
  return Promise.resolve(undefined);
}
export function usePersonalSpaceQuery(_enabled?: boolean): any {
  return { data: undefined };
}
export function prefetchTemplates() {}
export async function applyTemplate(data: {
  template: ITemplate;
  pageId?: string;
  variableValues?: TemplateVariableValues;
}): Promise<ITemplate> {
  const template = await getTemplate(data.template.id);
  return {
    ...template,
    html: DOMPurify.sanitize(await markdownToHtml(template.content || "")),
  };
}
export function applyTemplateToPage(
  editor: any,
  title: any,
  template: ITemplate,
) {
  if (
    !editor?.isEditable ||
    editor.isDestroyed ||
    !editor.isEmpty ||
    typeof template?.html !== "string"
  )
    return false;
  if (title && !title.isDestroyed && title.isEmpty && template.title)
    title.commands.setContent(template.title);
  return editor.commands.setContent(template.html || "<p></p>");
}
export function withoutUploadPlaceholders(value: any) {
  return value;
}
export const isCalendarEventDrag = (_event: any) => false;
export const isTimelinePress = (event: Event) => {
  if (!["mousedown", "pointerdown", "touchstart"].includes(event.type)) {
    return false;
  }
  const target = event.target;
  const element =
    target instanceof Element
      ? target
      : target instanceof Node
        ? target.parentElement
        : null;
  return !!element?.closest("[data-timeline-bar], [data-timeline-creatable]");
};
export function getHostnameUrl(_hostname?: string) {
  return "";
}
export function exchangeTokenRedirectUrl(_hostname: string, _token: string) {
  return "";
}
export const VERIFIED_STATUSES: string[] = [];
export type VerificationStatus = string;
export type BaseTemplate =
  | "table"
  | "kanban"
  | "calendar"
  | "timeline"
  | "form";
export type ITemplate = { id: string; title?: string; [key: string]: any };
export type TemplateVariableValues = Record<string, any>;
export type IAuthProvider = {
  id: string;
  name: string;
  type: string;
  [key: string]: any;
};
export type IApiKey = { id: string; name: string; [key: string]: any };
export type ILicenseInfo = { tier?: string; [key: string]: any };
export const getLicenseInfo = async (..._args: any[]) => undefined;
export const getSsoProviders = async (..._args: any[]) => [];
export const getApiKeys = async (..._args: any[]) => [];
export const getAuditLogs = async (..._args: any[]) => [];
export const getVerificationList = async (..._args: any[]) => [];
export const getScimTokens = async (..._args: any[]) => [];
export const getBillingInfo = async (..._args: any[]) => undefined;
export const getBilling = getBillingInfo;
export const getBillingPlans = getBillingInfo;
export const getSubscription = getBillingInfo;
export const getInvoices = async (..._args: any[]) => [];
export function useEntitlements() {
  return { data: null };
}
export function VerificationStatusBadge(_props: {
  status?: string;
  children?: ReactNode;
}) {
  return null;
}
export const getStatusCssColor = (_status: string) => "gray";
export const getStatusLabel = (status: string, _t?: any) => status;
