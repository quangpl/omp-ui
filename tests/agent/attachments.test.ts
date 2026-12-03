import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { MAX_IMAGE_BYTES, MAX_IMAGES, prepareFeedbackText } from "@/lib/agent/attachments";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

let root: string;
let folder: string;
let previousDataDir: string | undefined;

const url = (name: string, taskId = "T") => `/api/v1/tasks/${taskId}/files/${encodeURIComponent(name)}`;

beforeAll(() => {
  root = mkdtempSync(path.join(tmpdir(), "omp-ui-attachments-test-"));
  previousDataDir = process.env.DATA_DIR;
  process.env.DATA_DIR = root;
  folder = path.join(root, "files", "tasks", "T");
  mkdirSync(folder, { recursive: true });
  mkdirSync(path.join(root, "files", "tasks", "OTHER"), { recursive: true });
  writeFileSync(path.join(folder, "20260101-000000-1-shot.png"), PNG);
  writeFileSync(path.join(folder, "photo.jpg"), JPEG);
  writeFileSync(path.join(folder, "fake.png"), "not an image");
  writeFileSync(path.join(folder, "notes (1).txt"), "hello");
  writeFileSync(path.join(root, "secret.png"), PNG);
  writeFileSync(path.join(root, "files", "tasks", "OTHER", "theirs.png"), PNG);
  symlinkSync(path.join(root, "secret.png"), path.join(folder, "link.png"));
});

afterAll(() => {
  if (previousDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = previousDataDir;
  rmSync(root, { recursive: true, force: true });
});

describe("prepareFeedbackText", () => {
  it("replaces an image link with @path and returns the image", async () => {
    const result = await prepareFeedbackText(`look [shot.png](${url("20260101-000000-1-shot.png")})`, "T");
    expect(result.text).toBe(`look @${path.join(folder, "20260101-000000-1-shot.png")}`);
    expect(result.images).toEqual([{ type: "image", mimeType: "image/png", data: PNG.toString("base64") }]);
  });

  it("sends a non-image file as an @path mention only, including parentheses in its name", async () => {
    const result = await prepareFeedbackText(`see [notes](${url("notes (1).txt")}) now`, "T");
    expect(result.text).toBe(`see @${path.join(folder, "notes (1).txt")} now`);
    expect(result.images).toEqual([]);
  });

  it("handles markdown images, absolute origins and bare URLs; sniffs the real type", async () => {
    const result = await prepareFeedbackText(
      `![a](http://localhost:3000${url("photo.jpg")})\nbare ${url("photo.jpg")}. and ${url("fake.png")}`,
      "T",
    );
    expect(result.text).toBe(
      `@${path.join(folder, "photo.jpg")}\nbare @${path.join(folder, "photo.jpg")}. and @${path.join(folder, "fake.png")}`,
    );
    // The same file twice is one image; a .png that is not an image is no image.
    expect(result.images).toEqual([{ type: "image", mimeType: "image/jpeg", data: JPEG.toString("base64") }]);
  });

  it("leaves other cards' links, traversal, symlink escapes and missing files untouched", async () => {
    const text = [
      `[x](${url("theirs.png", "OTHER")})`,
      "[y](/api/v1/boards/T/files/photo.jpg)",
      "[z](/api/v1/tasks/T/files/..%2F..%2Fsecret.png)",
      "[w](/api/v1/tasks/T/files/../../secret.png)",
      `[l](${url("link.png")})`,
      `[m](${url("missing.png")})`,
      "[plain](https://example.com/a.png)",
    ].join("\n");
    const result = await prepareFeedbackText(text, "T");
    expect(result).toEqual({ text, images: [] });
  });

  it("sends at most MAX_IMAGES images and none above the size limit", async () => {
    const names: string[] = [];
    for (let i = 0; i < MAX_IMAGES + 2; i++) {
      names.push(`many-${i}.png`);
      writeFileSync(path.join(folder, `many-${i}.png`), PNG);
    }
    writeFileSync(path.join(folder, "huge.png"), Buffer.concat([PNG, Buffer.alloc(MAX_IMAGE_BYTES)]));
    const text = [...names, "huge.png"].map((name) => `[${name}](${url(name)})`).join("\n");
    const result = await prepareFeedbackText(text, "T");
    expect(result.images).toHaveLength(MAX_IMAGES);
    expect(result.text.split("\n").every((line) => line.startsWith(`@${folder}/`))).toBe(true);
    const huge = await prepareFeedbackText(`[h](${url("huge.png")})`, "T");
    expect(huge).toEqual({ text: `@${path.join(folder, "huge.png")}`, images: [] });
  });

  it("returns text without links unchanged", async () => {
    expect(await prepareFeedbackText("just words", "T")).toEqual({ text: "just words", images: [] });
  });
});
