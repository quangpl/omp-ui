// Attachments in card comments: the Activity/Review chat uploads a file to the card's shared files
// and links it in the comment (`[name](/api/v1/tasks/<id>/files/<file>)`). For the agent each link
// becomes an `@<absolute path>` mention, and images also travel natively like an image pasted into
// the omp TUI.
import fs from "node:fs/promises";
import path from "node:path";
import { filesFolder, resolveFile } from "@/lib/files";
import type { RpcImage } from "@/lib/agent/rpc";

/** Largest image sent inline; bigger ones stay `@path` mentions. */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
/** Most images sent inline with one message. */
export const MAX_IMAGES = 8;

const IMAGE_EXTENSIONS: Record<string, true> = { ".png": true, ".jpg": true, ".jpeg": true, ".gif": true, ".webp": true };

const PATH_PART = String.raw`(?:[^\s()<>]|\([^\s()<>]*\))+`;

function linkPattern(taskId: string): RegExp {
  const target = String.raw`(?:https?:\/\/[^\s/()<>]+)?\/api\/v1\/tasks\/${taskId}\/files\/${PATH_PART}`;
  // A markdown link or image (label dropped), or the bare URL.
  return new RegExp(String.raw`!?\[[^\]]*\]\(\s*<?(${target})>?\s*\)|(${target})`, "g");
}

/** The image type from the file's first bytes (null when it is none of png/jpeg/gif/webp). */
function sniffImage(head: Buffer): RpcImage["mimeType"] | null {
  if (head.length >= 8 && head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return "image/png";
  }
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
  if (head.length >= 6 && (head.toString("latin1", 0, 6) === "GIF87a" || head.toString("latin1", 0, 6) === "GIF89a")) {
    return "image/gif";
  }
  if (head.length >= 12 && head.toString("latin1", 0, 4) === "RIFF" && head.toString("latin1", 8, 12) === "WEBP") {
    return "image/webp";
  }
  return null;
}

/** The file inside the card's folder a URL path names (symlinks resolved), or null for anything else. */
async function resolveAttachment(taskId: string, url: string): Promise<string | null> {
  const marker = "/files/";
  const encoded = url.slice(url.indexOf(marker) + marker.length);
  let name: string;
  try {
    name = decodeURIComponent(encoded);
  } catch {
    return null;
  }
  if (name.includes("\\")) return null;
  try {
    const file = resolveFile("tasks", taskId, name);
    const [real, folder] = await Promise.all([fs.realpath(file), fs.realpath(filesFolder("tasks", taskId))]);
    if (!real.startsWith(folder + path.sep)) return null;
    if (!(await fs.stat(real)).isFile()) return null;
    return file;
  } catch {
    return null;
  }
}

async function readImage(file: string): Promise<RpcImage | null> {
  if (!IMAGE_EXTENSIONS[path.extname(file).toLowerCase()]) return null;
  try {
    if ((await fs.stat(file)).size > MAX_IMAGE_BYTES) return null;
    const data = await fs.readFile(file);
    const mimeType = sniffImage(data);
    return mimeType ? { type: "image", mimeType, data: data.toString("base64") } : null;
  } catch {
    return null;
  }
}

/**
 * Comment text as the agent gets it: every link to one of THIS card's files becomes `@<absolute
 * path>`, and the images among them (at most MAX_IMAGES, each up to MAX_IMAGE_BYTES) are returned to
 * be sent inline. Links to other cards or boards, paths that escape the folder and files that cannot
 * be read stay as written.
 */
export async function prepareFeedbackText(text: string, taskId: string): Promise<{ text: string; images: RpcImage[] }> {
  const pattern = linkPattern(taskId);
  const matches = [...text.matchAll(pattern)];
  if (matches.length === 0) return { text, images: [] };

  const files = new Map<string, string | null>();
  const resolved = matches.map((match) => {
    const bare = match[1] === undefined;
    let url = (match[1] ?? match[2])!;
    // Sentence punctuation after a bare URL is not part of it.
    const trailing = bare ? (/[.,;:!]+$/.exec(url)?.[0] ?? "") : "";
    if (trailing) url = url.slice(0, -trailing.length);
    return { match, url, trailing };
  });
  await Promise.all(
    [...new Set(resolved.map((r) => r.url))].map(async (url) => files.set(url, await resolveAttachment(taskId, url))),
  );

  const images: RpcImage[] = [];
  const imageFiles = new Set<string>();
  let out = "";
  let last = 0;
  for (const { match, url, trailing } of resolved) {
    const file = files.get(url);
    if (!file) continue;
    out += `${text.slice(last, match.index)}@${file}${trailing}`;
    last = match.index + match[0].length;
    if (images.length < MAX_IMAGES && !imageFiles.has(file)) {
      imageFiles.add(file);
      const image = await readImage(file);
      if (image) images.push(image);
    }
  }
  return { text: out + text.slice(last), images };
}
