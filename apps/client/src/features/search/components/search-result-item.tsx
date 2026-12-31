import React from "react";
import {
  Group,
  Center,
  Text,
  ActionIcon,
  Tooltip,
  getDefaultZIndex,
} from "@mantine/core";
import { Spotlight } from "@mantine/spotlight";
import { Link } from "react-router-dom";
import {
  IconFile,
  IconDownload,
  IconRosetteDiscountCheckFilled,
} from "@tabler/icons-react";
import { buildPageUrl, getPageTitle } from "@/features/page/page.utils";
import { PageListIcon } from "@/components/common/page-list-icon";
import { Tag } from "@/components/ui/tag";
import {
  IAttachmentSearch,
  IPageSearch,
} from "@/features/search/types/search.types";
import DOMPurify from "dompurify";
import { useTranslation } from "react-i18next";
import { timeAgo } from "@/lib/time.ts";
import { VERIFIED_STATUSES } from "@/features/community/compat";
import { getStatusCssColor, getStatusLabel } from "@/features/community/compat";

interface SearchResultItemProps {
  result: IPageSearch | IAttachmentSearch;
  isAttachmentResult: boolean;
  showSpace?: boolean;
}

// Spotlight hardcodes tabIndex={-1} after spreading props; a ref wins and
// React never writes -1 back because the prop value never changes
const makeActionTabbable = (el: HTMLElement | null) => {
  if (el) {
    el.tabIndex = 0;
  }
};

export function SearchResultLink(props: {
  to: string;
  className?: string;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <Spotlight.Action
      component={Link}
      ref={makeActionTabbable}
      style={{ userSelect: "none" }}
      {...props}
    />
  );
}

export function SearchResultItem({
  result,
  isAttachmentResult,
  showSpace,
}: SearchResultItemProps) {
  const { t } = useTranslation();

  if (isAttachmentResult) {
    const attachmentResult = result as IAttachmentSearch;

    const handleDownload = (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const downloadUrl = `/api/files/${attachmentResult.id}/${attachmentResult.fileName}`;
      window.open(downloadUrl, "_blank");
    };

    return (
      <SearchResultLink
        to={buildPageUrl(
          attachmentResult.space.slug,
          attachmentResult.page.slugId,
          attachmentResult.page.title,
        )}
      >
        <Group wrap="nowrap" w="100%">
          <Center>
            <IconFile size={16} />
          </Center>

          <div style={{ flex: 1, minWidth: 0 }}>
            <Group justify="space-between" wrap="nowrap" gap="xs">
              <Text truncate>{attachmentResult.fileName}</Text>
              <Text size="xs" c="dimmed" style={{ flexShrink: 0 }}>
                {timeAgo(attachmentResult.updatedAt)}
              </Text>
            </Group>
            <Group
              justify="space-between"
              wrap="nowrap"
              gap="xs"
              align="flex-start"
            >
              <Text size="xs" opacity={0.6} miw={0}>
                {attachmentResult.space.name} • {attachmentResult.page.title}
              </Text>
              {showSpace && attachmentResult.space.archivedAt && (
                <Tag style={{ flexShrink: 0 }}>{t("Archived")}</Tag>
              )}
            </Group>

            {attachmentResult?.highlight && (
              <Text
                opacity={0.6}
                size="xs"
                dangerouslySetInnerHTML={{
                  __html: DOMPurify.sanitize(attachmentResult.highlight, {
                    ALLOWED_TAGS: ["mark", "em", "strong", "b"],
                    ALLOWED_ATTR: [],
                  }),
                }}
              />
            )}
          </div>

          <Tooltip
            label={t("Download attachment")}
            zIndex={getDefaultZIndex("max")}
            withArrow
          >
            <ActionIcon
              variant="subtle"
              color="gray"
              aria-label={t("Download attachment")}
              onClick={handleDownload}
            >
              <IconDownload size={18} />
            </ActionIcon>
          </Tooltip>
        </Group>
      </SearchResultLink>
    );
  } else {
    const pageResult = result as IPageSearch;
    const verificationStatus = pageResult.verificationStatus;
    const isVerified =
      !!verificationStatus && VERIFIED_STATUSES.includes(verificationStatus);
    const verificationLabel = isVerified
      ? getStatusLabel(verificationStatus, t)
      : undefined;
    return (
      <SearchResultLink
        to={buildPageUrl(
          pageResult.space.slug,
          pageResult.slugId,
          pageResult.title,
          undefined,
          pageResult.matchedText,
          pageResult.wholeWord
        )}
      >
        <Group wrap="nowrap" w="100%">
          <Center>
            <PageListIcon icon={pageResult.icon} />
          </Center>

          <div style={{ flex: 1, minWidth: 0 }}>
            <Group justify="space-between" wrap="nowrap" gap="xs">
              <Group gap={4} wrap="nowrap" miw={0}>
                {isVerified && (
                  <Tooltip
                    label={verificationLabel}
                    zIndex={getDefaultZIndex("max")}
                    withArrow
                  >
                    <IconRosetteDiscountCheckFilled
                      size={16}
                      role="img"
                      aria-label={verificationLabel}
                      color={getStatusCssColor(verificationStatus)}
                      style={{ flexShrink: 0 }}
                    />
                  </Tooltip>
                )}
                <Text truncate>{getPageTitle(pageResult.title, false, t)}</Text>
              </Group>
              <Text size="xs" c="dimmed" style={{ flexShrink: 0 }}>
                {timeAgo(pageResult.updatedAt)}
              </Text>
            </Group>

            {showSpace && pageResult.space && (
              <Group justify="space-between" gap="xs">
                <Tag>{pageResult.space.name}</Tag>
                {pageResult.space.archivedAt && <Tag>{t("Archived")}</Tag>}
              </Group>
            )}

            {pageResult.highlight && (
              <Text
                opacity={0.6}
                size="xs"
                dangerouslySetInnerHTML={{
                  __html: DOMPurify.sanitize(pageResult.highlight, {
                    ALLOWED_TAGS: ["mark", "em", "strong", "b"],
                    ALLOWED_ATTR: [],
                  }),
                }}
              />
            )}
          </div>
        </Group>
      </SearchResultLink>
    );
  }
}
