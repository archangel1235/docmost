import DOMPurify from "dompurify";

export const HTML_PREVIEW_MAX_BYTES = 2 * 1024 * 1024;

export const HTML_PREVIEW_CSP = [
  "default-src 'none'",
  "script-src 'none'",
  "style-src 'unsafe-inline'",
  "img-src data:",
  "font-src 'none'",
  "connect-src 'none'",
  "media-src 'none'",
  "object-src 'none'",
  "frame-src 'none'",
  "child-src 'none'",
  "worker-src 'none'",
  "manifest-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

export class HtmlPreviewTooLargeError extends Error {}

const htmlExtension = /\.html?$/i;
const dataImage = /^data:image\/(?:[a-z0-9.+-]+)(?:;[a-z0-9=.+-]+)*,/i;

function fileNameFromPath(path: string): string {
  try {
    return decodeURIComponent(path.slice(path.lastIndexOf("/") + 1));
  } catch {
    return "";
  }
}

export function isHtmlAttachment(name: unknown, url?: unknown): boolean {
  if (typeof name === "string" && name.trim()) return htmlExtension.test(name.trim());
  return typeof url === "string" && htmlExtension.test(fileNameFromPath(url.split(/[?#]/)[0]));
}

export function trustedHtmlAttachmentUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value || value !== value.trim()) return null;
  if (/\\|\p{Cc}/u.test(value)) return null;
  const relative = value.startsWith("/") && !value.startsWith("//");
  if (!relative && !/^https?:\/\//i.test(value)) return null;

  try {
    const origin = window.location.origin;
    const url = new URL(value, origin);
    if (url.origin !== origin || url.username || url.password || url.hash) return null;
    if (!/^\/(?:api\/)?files\/(?:public\/)?[a-zA-Z0-9_-]+\/[^/]+$/.test(url.pathname)) return null;

    const filename = url.pathname.slice(url.pathname.lastIndexOf("/") + 1);
    let decoded = filename;
    for (let i = 0; i < 3; i++) {
      try {
        const next = decodeURIComponent(decoded);
        if (next === decoded) break;
        decoded = next;
      } catch {
        return null;
      }
    }
    if (decoded === "." || decoded === ".." || /[/\\]|\p{Cc}/u.test(decoded)) return null;
    if (/%(?:2f|5c|25)/i.test(decoded)) return null;

    const publicFile = /^\/(?:api\/)?files\/public\//.test(url.pathname);
    if ([...url.searchParams.keys()].some((key) => key !== "jwt" || !publicFile)) return null;
    if (publicFile && url.searchParams.getAll("jwt").length !== 1) return null;
    if (publicFile && !/^[a-z0-9_.-]+$/i.test(url.searchParams.get("jwt") || "")) return null;

    if (!url.pathname.startsWith("/api/")) url.pathname = `/api${url.pathname}`;
    return url.href;
  } catch {
    return null;
  }
}

export async function fetchHtmlAttachment(url: string, signal: AbortSignal): Promise<string> {
  const response = await fetch(url, {
    credentials: "same-origin",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal,
  });
  if (!response.ok) throw new Error("Could not load HTML attachment");

  const length = response.headers.get("content-length");
  if (length && Number(length) > HTML_PREVIEW_MAX_BYTES) {
    await response.body?.cancel().catch(() => {});
    throw new HtmlPreviewTooLargeError();
  }

  if (!response.body) {
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > HTML_PREVIEW_MAX_BYTES) {
      throw new HtmlPreviewTooLargeError();
    }
    return text;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > HTML_PREVIEW_MAX_BYTES) {
        await reader.cancel().catch(() => {});
        throw new HtmlPreviewTooLargeError();
      }
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}

// The template parser is inert (even img and iframe cannot start requests). Keep
// the HTML wrappers as ordinary elements in that parser so their attributes survive.
function preserveHtmlWrappers(source: string): string {
  const tokens = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<(script|style|title|textarea|xmp|iframe|noembed|noframes|noscript|plaintext)(?=[\s/>])(?:[^>"']|"[^"]*"|'[^']*')*>(?:[\s\S]*?<\/\1\s*>|[\s\S]*$)|<\/?(html|head|body)(?=[\s/>])(?:[^>"']|"[^"]*"|'[^']*')*>/gi;
  return source.replace(tokens, (token, raw: string | undefined, wrapper: string | undefined) => {
    if (!wrapper) return token;
    return token.replace(/^<(\/?)(html|head|body)/i, (_, closing: string, name: string) =>
      `<${closing}docmost-${name.toLowerCase()}`,
    );
  });
}

function decodeCssEscapes(css: string): string {
  return css.replace(/\\(?:([0-9a-f]{1,6})(?:\r\n|[ \t\r\n\f])?|([^\n\r\f]))/gi, (_, hex: string, char: string) => {
    if (!hex) return char;
    const code = parseInt(hex, 16);
    return code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff) ? "\uFFFD" : String.fromCodePoint(code);
  });
}

function cssStringEnd(css: string, start: number): number {
  const quote = css[start];
  for (let i = start + 1; i < css.length; i++) {
    if (css[i] === "\\") i++;
    else if (css[i] === quote) return i;
  }
  return css.length;
}

function cssTermEnd(css: string, start: number, end: string): number {
  let depth = 0;
  for (let i = start; i < css.length; i++) {
    if (css[i] === '"' || css[i] === "'") i = cssStringEnd(css, i);
    else if (css[i] === "(") depth++;
    else if (css[i] === ")" && depth) depth--;
    else if (css[i] === end && depth === 0) return i;
  }
  return css.length;
}

function safeDataImage(value: string): boolean {
  const trimmed = value.trim();
  if (!dataImage.test(trimmed) || /\p{Cc}/u.test(trimmed)) return false;
  const comma = trimmed.indexOf(",");
  const header = trimmed.slice(0, comma);
  if (!/^data:image\/svg\+xml(?:;|$)/i.test(header)) return true;
  try {
    const payload = trimmed.slice(comma + 1);
    const svg = /;base64$/i.test(header) ? atob(payload) : decodeURIComponent(payload);
    return !/<(?:[\w.-]+:)?(?:script|foreignObject)\b|(?:\s|<)on[\w-]+\s*=|javascript:|@import\b|url\s*\(\s*['"]?(?!#)/i.test(svg);
  } catch {
    return false;
  }
}

export function sanitizePreviewCss(css: string): string {
  const uncommented = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const decoded = decodeCssEscapes(uncommented);
  const unsafe = /@import\b|(?:url|(?:-webkit-)?image-set|expression)\s*\(|(?:behavior|-moz-binding)\s*:/i.test(decoded);
  if (!unsafe) return css;

  // Escapes are only decoded when a sensitive token is present; use the decoded
  // text in that case so obfuscated URLs/imports cannot hide from this pass.
  let output = "";
  const tokens = /@import\b|(?:url|(?:-webkit-)?image-set|expression)\s*\(|(?:behavior|-moz-binding)\s*:/gi;
  let end = 0;
  let match: RegExpExecArray | null;
  while ((match = tokens.exec(decoded))) {
    const start = match.index;
    if (start < end) continue;
    output += decoded.slice(end, start);
    const token = match[0].toLowerCase();
    if (token.startsWith("@")) {
      end = cssTermEnd(decoded, tokens.lastIndex, ";");
      if (end < decoded.length) end++;
    } else if (token.endsWith(":")) {
      end = cssTermEnd(decoded, tokens.lastIndex, ";");
      if (end < decoded.length) end++;
    } else {
      const close = cssTermEnd(decoded, tokens.lastIndex, ")");
      const value = decoded.slice(tokens.lastIndex, close).trim();
      const unquoted = value.replace(/^(['"])([\s\S]*)\1$/, "$2");
      if (token.startsWith("url") && safeDataImage(unquoted)) output += `url("${unquoted}")`;
      end = close < decoded.length ? close + 1 : close;
    }
    tokens.lastIndex = end;
  }
  return output + decoded.slice(end);
}

function sanitizeSrcset(value: string): string | null {
  const candidates = value.split(/,\s+(?=\S)/);
  const safe = candidates.filter((candidate) => {
    const trimmed = candidate.trim();
    const match = /^(\S+)(?:\s+(?:\d+w|\d+h|(?:\d+(?:\.\d+)?|\.\d+)x))?$/.exec(trimmed);
    return match && safeDataImage(match[1]);
  });
  return safe.length ? safe.join(", ") : null;
}

const forbidden = [
  "script", "iframe", "frame", "frameset", "object", "embed", "applet",
  "link", "base", "meta", "form", "input", "button", "select", "textarea",
  "option", "audio", "video", "source", "track", "portal", "foreignobject",
  "animate", "animatemotion", "animatetransform", "set", "use", "feimage",
  "noscript", "noembed", "noframes", "plaintext", "xmp",
];
const urlAttributes = [
  "href", "xlink:href", "src", "srcset", "imagesrcset", "poster", "background",
  "action", "formaction", "data", "codebase", "cite", "longdesc", "manifest",
  "profile", "ping", "archive", "classid", "icon", "lowsrc", "dynsrc",
];
const wrapperAttributes = ["id", "class", "style", "lang", "dir"];

export function sanitizeHtmlPreview(source: string): string {
  const inert = document.implementation.createHTMLDocument("");
  const template = inert.createElement("template");
  template.innerHTML = preserveHtmlWrappers(source);
  template.content.querySelectorAll("template").forEach((node) => node.remove());
  template.content.querySelectorAll("style").forEach((style) => {
    style.textContent = (style.textContent || "").replace(/</g, "\\3C ");
  });

  DOMPurify.sanitize(template, {
    IN_PLACE: true,
    ADD_TAGS: ["template", "docmost-html", "docmost-head", "docmost-body"],
    FORBID_TAGS: forbidden,
    FORBID_ATTR: ["srcdoc", "is", "target", "download", "autofocus", "contenteditable", "tabindex"],
    ALLOW_DATA_ATTR: false,
  });

  const htmlWrapper = template.content.querySelector("docmost-html");
  const headWrapper = template.content.querySelector("docmost-head");
  const bodyWrapper = template.content.querySelector("docmost-body");
  const head = inert.createElement("head");
  const body = inert.createElement("body");
  for (const attr of wrapperAttributes) {
    if (bodyWrapper?.hasAttribute(attr)) {
      body.setAttribute(attr, bodyWrapper.getAttribute(attr)!);
    }
  }

  const title = headWrapper?.querySelector("title") || template.content.querySelector("title");
  if (title) head.appendChild(title);
  const styles = [...template.content.querySelectorAll("style")];
  for (const style of styles) head.appendChild(style);

  const contents = bodyWrapper ?? htmlWrapper ?? template.content;
  for (const child of [...contents.childNodes]) {
    if (child !== headWrapper && child !== bodyWrapper && child !== htmlWrapper) body.appendChild(child);
  }

  for (const element of [head, body, ...body.querySelectorAll("*"), ...head.querySelectorAll("*"), ...(htmlWrapper ? [htmlWrapper] : [])]) {
    if (element.localName === "style") {
      element.textContent = sanitizePreviewCss(element.textContent || "").replace(/</g, "\\3C ");
      if (element.hasAttribute("type") && element.getAttribute("type") !== "text/css") element.removeAttribute("type");
    }
    if (element.hasAttribute("style")) {
      const style = sanitizePreviewCss(element.getAttribute("style")!);
      if (style) element.setAttribute("style", style);
      else element.removeAttribute("style");
    }
    for (const attr of [...element.attributes]) {
      if (/^on/i.test(attr.name) || urlAttributes.includes(attr.name.toLowerCase())) {
        const name = attr.name.toLowerCase();
        if (name === "src" && element.localName === "img" && safeDataImage(attr.value)) continue;
        if (name === "srcset" && element.localName === "img") {
          const safe = sanitizeSrcset(attr.value);
          if (safe) { element.setAttribute(attr.name, safe); continue; }
        }
        if ((name === "href" || name === "xlink:href") && element.localName === "image" && safeDataImage(attr.value)) continue;
        element.removeAttributeNode(attr);
      }
    }
  }

  const htmlAttributes = wrapperAttributes.map((attr) =>
    htmlWrapper?.hasAttribute(attr) ? ` ${attr}="${escapeAttribute(htmlWrapper.getAttribute(attr)!)}"` : "",
  ).join("");
  return `<!doctype html><html${htmlAttributes}><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${HTML_PREVIEW_CSP}">${head.innerHTML}</head><body${serializeBodyAttributes(body)}>${body.innerHTML}</body></html>`;
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

function serializeBodyAttributes(body: HTMLElement): string {
  return [...body.attributes].map((attr) => ` ${attr.name}="${escapeAttribute(attr.value)}"`).join("");
}
