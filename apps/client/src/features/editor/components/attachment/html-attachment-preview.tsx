import { Loader, Text } from "@mantine/core";
import { useElementSize } from "@mantine/hooks";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatBytes } from "@/lib";
import {
  fetchHtmlAttachment,
  HTML_PREVIEW_MAX_BYTES,
  HtmlPreviewTooLargeError,
  sanitizeHtmlPreview,
} from "./html-preview";
import classes from "./attachment-view.module.css";

type State = "loading" | "ready" | "error" | "too-large";
export const HTML_PREVIEW_WIDTH = 840;

function PreviewSizeMessage() {
  const { t } = useTranslation();
  return (
    <div className={classes.message} role="alert">
      <Text size="sm" c="red">
        {t("HTML preview is limited to {{limit}}. Download the original to view it.", {
          limit: formatBytes(HTML_PREVIEW_MAX_BYTES),
        })}
      </Text>
    </div>
  );
}

export function HtmlAttachmentPreview({
  url,
  name,
  size,
}: {
  url: string;
  name?: string;
  size?: unknown;
}) {
  const knownSize = typeof size === "number" || typeof size === "string" ? Number(size) : NaN;
  const tooLarge = Number.isFinite(knownSize) && knownSize > HTML_PREVIEW_MAX_BYTES;

  return (
    <div className={classes.preview}>
      {tooLarge ? (
        <PreviewSizeMessage />
      ) : (
        <HtmlAttachmentContent key={url} url={url} name={name} />
      )}
    </div>
  );
}

function HtmlAttachmentContent({ url, name }: { url: string; name?: string }) {
  const { t } = useTranslation();
  const { ref, width, height } = useElementSize<HTMLDivElement>();
  const [state, setState] = useState<State>("loading");
  const [html, setHtml] = useState("");
  const frameWidth = Math.max(HTML_PREVIEW_WIDTH, width);
  const scale = width > 0 ? Math.min(1, width / frameWidth) : 1;
  const frameHeight = height > 0 ? height / scale : undefined;

  useEffect(() => {
    const controller = new AbortController();
    fetchHtmlAttachment(url, controller.signal)
      .then((source) => {
        if (controller.signal.aborted) return;
        const safe = sanitizeHtmlPreview(source);
        if (!controller.signal.aborted) {
          setHtml(safe);
          setState("ready");
        }
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setState(error instanceof HtmlPreviewTooLargeError ? "too-large" : "error");
      });
    return () => controller.abort();
  }, [url]);

  return (
    <>
      {state === "loading" && (
        <div className={classes.message} role="status">
          <Loader size="sm" />
          <Text size="sm">{t("Loading preview")}</Text>
        </div>
      )}
      {state === "error" && (
        <div className={classes.message} role="alert">
          <Text size="sm" c="red">{t("Could not load this HTML attachment")}</Text>
        </div>
      )}
      {state === "too-large" && <PreviewSizeMessage />}
      {state === "ready" && (
        <div
          ref={typeof ResizeObserver === "undefined" ? undefined : ref}
          className={classes.viewport}
          data-html-preview-viewport
          data-measured={width > 0 ? "true" : undefined}
        >
          <div className={classes.canvas}>
            <iframe
              className={classes.frame}
              style={{ width: frameWidth, height: frameHeight, transform: `scale(${scale})` }}
              title={name || t("HTML preview")}
              srcDoc={html}
              sandbox=""
              referrerPolicy="no-referrer"
              tabIndex={0}
            />
          </div>
        </div>
      )}
    </>
  );
}
