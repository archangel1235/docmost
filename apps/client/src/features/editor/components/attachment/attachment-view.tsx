import { NodeViewProps, NodeViewWrapper } from "@tiptap/react";
import { Group, Text, Paper, ActionIcon, Button, Loader, Tooltip } from "@mantine/core";
import { getFileUrl } from "@/lib/config.ts";
import {
  IconDownload,
  IconFileTypePdf,
  IconMusic,
  IconPaperclip,
} from "@tabler/icons-react";
import { useHover } from "@mantine/hooks";
import { formatBytes } from "@/lib";
import { useTranslation } from "react-i18next";
import { useCallback, useId, useState } from "react";
import { HtmlAttachmentPreview } from "./html-attachment-preview";
import { isHtmlAttachment, trustedHtmlAttachmentUrl } from "./html-preview";
import classes from "./attachment-view.module.css";

function attachmentDownloadUrl(url: unknown): string | null {
  if (typeof url !== "string" || !url) return null;
  const resolved = getFileUrl(url);
  if (!resolved || (/^https?/i.test(url) && !/^https?:\/\//i.test(url))) return null;
  try {
    const { protocol } = new URL(resolved, window.location.origin);
    return protocol === "http:" || protocol === "https:" ? resolved : null;
  } catch {
    return null;
  }
}

export default function AttachmentView(props: NodeViewProps) {
  const { t } = useTranslation();
  const { editor, node, getPos, selected } = props;
  const { url, name, size, mime, attachmentId, placeholder } = node.attrs;
  const { hovered, ref } = useHover();
  const previewId = useId();
  const [preview, setPreview] = useState(false);

  const isPdf = mime === "application/pdf" || name?.toLowerCase().endsWith(".pdf");
  const isAudio = mime?.startsWith("audio/") || name?.toLowerCase().endsWith(".mp3");
  const isHtml = isHtmlAttachment(name, url);
  const htmlUrl = isHtml ? trustedHtmlAttachmentUrl(url) : null;
  const downloadUrl = attachmentDownloadUrl(url);

  const handleEmbedAs = useCallback(
    (type: "pdf" | "audio") => {
      const pos = getPos();
      if (pos === undefined || !url) return;

      const nodeSize = node.nodeSize;

      editor
        .chain()
        .insertContentAt(
          { from: pos, to: pos + nodeSize },
          {
            type,
            attrs: {
              src: url,
              name,
              attachmentId,
              size,
            },
          },
        )
        .run();
    },
    [editor, getPos, node, url, name, attachmentId, size],
  );

  return (
    <NodeViewWrapper>
      <Paper withBorder p="4px" ref={ref} data-drag-handle>
        <Group
          justify="space-between"
          gap="xl"
          style={{ cursor: "pointer" }}
          wrap="nowrap"
          h={25}
        >
          <Group wrap="nowrap" gap="sm" style={{ minWidth: 0, flex: 1 }}>
            {!url && placeholder ? (
              <Loader size={20} style={{ flexShrink: 0 }} />
            ) : (
              <IconPaperclip size={20} style={{ flexShrink: 0 }} />
            )}

            <Text component="span" size="md" truncate="end" style={{ minWidth: 0 }}>
              {!url && placeholder ? t("Uploading {{name}}", { name }) : name}
            </Text>

            {size !== null && size !== undefined && Number.isFinite(Number(size)) && (
              <Text component="span" size="sm" c="dimmed" style={{ flexShrink: 0 }}>
                {formatBytes(Number(size))}
              </Text>
            )}
          </Group>

          {url && (selected || hovered || isHtml) && (
            <Group gap={4} wrap="nowrap" style={{ flexShrink: 0 }}>
              {htmlUrl && (
                <Button
                  className={classes.toggle}
                  size="compact-xs"
                  variant={preview ? "light" : "subtle"}
                  aria-expanded={preview}
                  aria-controls={previewId}
                  onClick={() => setPreview((open) => !open)}
                >
                  {t("Preview HTML")}
                </Button>
              )}
              {isPdf && editor.isEditable && (
                <Tooltip label={t("Embed as PDF")} position="top" withinPortal={false}>
                  <ActionIcon variant="default" aria-label={t("Embed as PDF")} onClick={() => handleEmbedAs("pdf")}>
                    <IconFileTypePdf size={18} />
                  </ActionIcon>
                </Tooltip>
              )}
              {isAudio && editor.isEditable && (
                <Tooltip label={t("Embed as audio")} position="top" withinPortal={false}>
                  <ActionIcon variant="default" aria-label={t("Embed as audio")} onClick={() => handleEmbedAs("audio")}>
                    <IconMusic size={18} />
                  </ActionIcon>
                </Tooltip>
              )}
              {downloadUrl && (
                <ActionIcon
                  component="a"
                  href={downloadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  download={isHtml ? name || true : undefined}
                  variant="default"
                  aria-label={t("Download")}
                >
                  <IconDownload size={18} />
                </ActionIcon>
              )}
            </Group>
          )}
        </Group>
        {htmlUrl && (
          <div id={previewId} role="region" aria-label={t("HTML preview")} hidden={!preview}>
            {preview && <HtmlAttachmentPreview key={htmlUrl} url={htmlUrl} name={name} size={size} />}
          </div>
        )}
      </Paper>
    </NodeViewWrapper>
  );
}
