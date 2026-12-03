import { describe, expect, it } from "vitest";
import {
  attachmentLink,
  attachmentName,
  buildCommentBody,
  extensionForMime,
  sanitiseFileName,
  uploadFileName,
} from "@/lib/composer-attachments";

const at = new Date(2026, 0, 2, 3, 4, 5);

describe("uploadFileName", () => {
  it("prefixes a local timestamp and the 1-based index", () => {
    expect(uploadFileName("shot.png", 1, at)).toBe("20260102-030405-1-shot.png");
    expect(uploadFileName("shot.png", 2, at)).toBe("20260102-030405-2-shot.png");
  });

  it("keeps the same original name unique across indexes and moments", () => {
    const names = [
      uploadFileName("a.png", 1, at),
      uploadFileName("a.png", 2, at),
      uploadFileName("a.png", 1, new Date(2026, 0, 2, 3, 4, 6)),
    ];
    expect(new Set(names).size).toBe(3);
  });

  it("produces a single path segment", () => {
    expect(uploadFileName("../../etc/passwd", 1, at)).toBe("20260102-030405-1-passwd");
    expect(uploadFileName("C:\\Users\\me\\report.pdf", 1, at)).toBe("20260102-030405-1-report.pdf");
  });
});

describe("sanitiseFileName", () => {
  it("replaces spaces and punctuation, keeping the extension", () => {
    expect(sanitiseFileName("My Screenshot (1).png")).toBe("My-Screenshot-1.png");
    expect(sanitiseFileName("a&b #c?.txt")).toBe("a-b-c.txt");
  });

  it("keeps letters from any script and drops leading dots", () => {
    expect(sanitiseFileName("báo cáo.pdf")).toBe("báo-cáo.pdf");
    expect(sanitiseFileName(".env")).toBe("env");
  });

  it("falls back when nothing usable remains", () => {
    expect(sanitiseFileName("???")).toBe("file");
    expect(sanitiseFileName("")).toBe("file");
    expect(sanitiseFileName("(1).png")).toBe("1.png");
  });

  it("bounds long names without losing the extension", () => {
    const out = sanitiseFileName(`${"x".repeat(400)}.png`);
    expect(out.endsWith(".png")).toBe(true);
    expect(out.length).toBeLessThanOrEqual(120);
  });
});

describe("attachmentName", () => {
  it("renames clipboard screenshots", () => {
    expect(attachmentName({ name: "image.png", type: "image/png" }, true)).toBe("pasted-image.png");
    expect(attachmentName({ name: "", type: "image/jpeg" }, true)).toBe("pasted-image.jpg");
  });

  it("keeps a picked file called image.png", () => {
    expect(attachmentName({ name: "image.png", type: "image/png" })).toBe("image.png");
  });

  it("takes the extension from the MIME type for nameless files", () => {
    expect(attachmentName({ name: "", type: "application/pdf" })).toBe("attachment.pdf");
    expect(attachmentName({ name: "", type: "" })).toBe("attachment.bin");
  });

  it("keeps real pasted file names", () => {
    expect(attachmentName({ name: "notes.md", type: "text/markdown" }, true)).toBe("notes.md");
  });
});

describe("extensionForMime", () => {
  it("maps known types and ignores parameters", () => {
    expect(extensionForMime("image/webp")).toBe("webp");
    expect(extensionForMime("text/plain; charset=utf-8")).toBe("txt");
    expect(extensionForMime("application/x-unknown")).toBeNull();
  });
});

describe("attachmentLink / buildCommentBody", () => {
  it("links to the task's file under its uploaded name", () => {
    expect(attachmentLink("t1", "shot.png", "20260102-030405-1-shot.png")).toBe(
      "[shot.png](/api/v1/tasks/t1/files/20260102-030405-1-shot.png)",
    );
  });

  it("percent-encodes spaces and parentheses so the link parses", () => {
    expect(attachmentLink("t1", "my file (1).png", "my file (1)!'*.png")).toBe(
      "[my file (1).png](/api/v1/tasks/t1/files/my%20file%20%281%29%21%27%2A.png)",
    );
  });

  it("keeps brackets and backslashes out of the link text", () => {
    expect(attachmentLink("t1", "a[1]\\b.txt", "x.txt")).toBe("[a_1__b.txt](/api/v1/tasks/t1/files/x.txt)");
  });

  it("puts the text first and each link on its own line", () => {
    const links = [attachmentLink("t", "a.png", "1-a.png"), attachmentLink("t", "b.pdf", "2-b.pdf")];
    expect(buildCommentBody("  look at this \n", links)).toBe(
      "look at this\n\n[a.png](/api/v1/tasks/t/files/1-a.png)\n[b.pdf](/api/v1/tasks/t/files/2-b.pdf)",
    );
  });

  it("allows attachment-only messages and text-only messages", () => {
    const link = attachmentLink("t", "a.png", "1-a.png");
    expect(buildCommentBody("   ", [link])).toBe(link);
    expect(buildCommentBody(" hi ", [])).toBe("hi");
  });
});
