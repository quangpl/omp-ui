import { describe, expect, it } from "vitest";
import { highlight } from "@/lib/markdown/highlight";

const kinds = (code: string, lang: string) => highlight(code, lang).map((line) => line.tokens.map((t) => [t.kind, t.text]));

describe("highlight", () => {
  it("classifies keywords, strings, numbers and comments", () => {
    expect(kinds('const n = 42; // answer\nreturn "a // b";', "ts")).toEqual([
      [["keyword", "const"], ["plain", " n = "], ["number", "42"], ["plain", "; "], ["comment", "// answer"]],
      [["keyword", "return"], ["plain", " "], ["string", '"a // b"'], ["plain", ";"]],
    ]);
  });

  it("keeps a block comment's lines as comment tokens", () => {
    expect(kinds("/* a\nb */ x", "js")).toEqual([[["comment", "/* a"]], [["comment", "b */"], ["plain", " x"]]]);
  });

  it("marks JSON keys apart from string values", () => {
    expect(kinds('{"a": "b", "n": true}', "json")[0]).toEqual([
      ["plain", "{"],
      ["property", '"a"'],
      ["plain", ": "],
      ["string", '"b"'],
      ["plain", ", "],
      ["property", '"n"'],
      ["plain", ": "],
      ["literal", "true"],
      ["plain", "}"],
    ]);
  });

  it("does not treat an apostrophe in prose or a shell $# as a string or comment", () => {
    expect(kinds("echo don't $# ok", "sh")).toEqual([[["plain", "echo don't $# ok"]]]);
  });

  it("tags diff lines by their role", () => {
    const lines = highlight("--- a/x\n+++ b/x\n@@ -1 +1 @@\n-old\n+new\n ctx", "diff");
    expect(lines.map((l) => l.line)).toEqual(["header", "header", "hunk", "deleted", "inserted", null]);
  });

  it("leaves unknown languages and CRLF input as plain lines", () => {
    expect(kinds("a\r\nb", "whatever")).toEqual([[["plain", "a"]], [["plain", "b"]]]);
  });
});
