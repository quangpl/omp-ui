// Pure helpers for files attached in the feedback composer: the upload name, the display name and the
// markdown the comment body carries so the agent receives each file.

/** Largest file the files API accepts (mirrors `MAX_UPLOAD_BYTES` on the server). */
export const MAX_ATTACHMENT_BYTES = 100 * 1024 * 1024;
/** Most files one message can carry. */
export const MAX_ATTACHMENTS = 10;
/** Longest comment body the API accepts. */
export const MAX_COMMENT_CHARS = 10000;

/** Longest sanitised file stem (the server allows 255 characters for the whole name). */
const MAX_STEM = 100;

const MIME_EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/bmp": "bmp",
  "image/svg+xml": "svg",
  "image/heic": "heic",
  "application/pdf": "pdf",
  "text/plain": "txt",
  "text/markdown": "md",
  "text/csv": "csv",
  "application/json": "json",
  "application/zip": "zip",
};

/** File extension (no dot) for a MIME type, or null when unknown. */
export function extensionForMime(mime: string): string | null {
  const type = mime.split(";")[0].trim().toLowerCase();
  if (MIME_EXTENSIONS[type]) return MIME_EXTENSIONS[type];
  // `image/x-foo` style subtypes that are a plain word still make a usable extension.
  const subtype = /^(?:image|audio|video)\/([a-z0-9]{1,8})$/.exec(type)?.[1];
  return subtype ?? null;
}

/**
 * Name a file is shown and sent under. Clipboard images arrive as `image.png` (or nameless): those become
 * `pasted-image.<ext>`; any other nameless file gets an extension from its MIME type.
 */
export function attachmentName(file: { name: string; type: string }, pasted = false): string {
  const base = file.name.split(/[\\/]/).pop()?.trim() ?? "";
  const ext = extensionForMime(file.type);
  const isImage = file.type.toLowerCase().startsWith("image/");
  if (!base || (pasted && isImage && /^image\.[a-z0-9]+$/i.test(base))) {
    return `${isImage ? "pasted-image" : "attachment"}.${ext ?? (isImage ? "png" : "bin")}`;
  }
  return base;
}

/** A single-segment, shell-and-URL friendly file name: letters, digits, `.`, `_` and `-` only. */
export function sanitiseFileName(name: string): string {
  const base = (name.split(/[\\/]/).pop() ?? "").normalize("NFC");
  const ext = /(?<=.)\.[A-Za-z0-9]{1,10}$/.exec(base)?.[0] ?? "";
  const stem = base
    .slice(0, base.length - ext.length)
    .replace(/[^\p{L}\p{M}\p{N}._-]+/gu, "-")
    .replace(/^[-._]+|[-._]+$/g, "")
    .slice(0, MAX_STEM)
    .replace(/[-._]+$/, "");
  return `${stem || "file"}${ext}`;
}

const two = (n: number) => String(n).padStart(2, "0");

/**
 * Name a file is uploaded under: `<yyyymmdd-hhmmss>-<n>-<sanitised name>` (local time). The files API keeps
 * one file per name and a repeated name overwrites, so the timestamp plus the 1-based `index` keep earlier
 * messages' files intact.
 */
export function uploadFileName(name: string, index: number, now: Date): string {
  const stamp = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
  return `${stamp}-${index}-${sanitiseFileName(name)}`;
}

/** `encodeURIComponent` plus the characters it leaves bare that can end a markdown link destination. */
function encodePathSegment(segment: string): string {
  return encodeURIComponent(segment).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/** Markdown link to a file uploaded to a card's shared files. */
export function attachmentLink(taskId: string, label: string, uploadedName: string): string {
  // Brackets and backslashes would end or escape the link text; control characters would break the line.
  // biome-ignore lint/suspicious/noControlCharactersInRegex: strip control characters
  const text = label.replace(/[\u0000-\u001f\u007f]/g, "").replace(/[[\]\\]/g, "_").trim() || "file";
  return `[${text}](/api/v1/tasks/${taskId}/files/${encodePathSegment(uploadedName)})`;
}

/** Comment body: the typed text, then one link per attachment on its own line. Attachment-only is fine. */
export function buildCommentBody(text: string, links: string[]): string {
  const typed = text.trim();
  if (links.length === 0) return typed;
  const files = links.join("\n");
  return typed ? `${typed}\n\n${files}` : files;
}
