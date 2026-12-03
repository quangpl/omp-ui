/**
 * Small syntax highlighter for fenced code in agent replies. Pure (no React): splits code into
 * lines of classified tokens. It knows comments, strings, numbers, keywords and literals of the
 * common language families plus JSON keys and unified diffs; anything it does not recognise stays
 * plain. Never throws and runs in linear time.
 */

export type TokenKind = "plain" | "comment" | "string" | "number" | "keyword" | "literal" | "property" | "meta";

export interface Token {
  kind: TokenKind;
  text: string;
}

export type LineKind = "inserted" | "deleted" | "hunk" | "header" | null;

export interface HighlightedLine {
  tokens: Token[];
  /** Diff role of the line (`diff` blocks only). */
  line: LineKind;
}

/** Code longer than this stays plain: highlighting a huge paste would only cost time. */
const MAX_HIGHLIGHT_CHARS = 60_000;

const CLIKE_WORDS =
  "abstract as async await break case catch class const constructor continue declare default defer delete do else enum export extends extern final finally fn for from func function go goto if impl implements import in interface internal is let loop match mod module mut namespace new of override package private protected pub public readonly ref return sealed select static struct super switch this throw trait try type typeof union unsafe use using var virtual void volatile where while with yield";
const PYTHON_WORDS =
  "and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield self";
const SHELL_WORDS =
  "case do done elif else esac exit export fi for function if in local return select set then unset until while";
const SQL_WORDS =
  "add all alter and as asc between by case column constraint create cross database default delete desc distinct drop else end exists foreign from full group having in index inner insert into is join key left like limit not null offset on or order outer primary references right select set table then union unique update values view when where with";
const LITERALS = "true false null nil none undefined nan True False None NULL";

const set = (words: string) => new Set(words.split(" ").filter(Boolean));

interface Grammar {
  keywords: ReadonlySet<string>;
  caseInsensitive?: boolean;
  /** Line comment openers. */
  line: readonly string[];
  /** Whether block comments exist. */
  block: boolean;
  /** Quote characters opening strings. */
  quotes: string;
  /** Python-style triple-quoted strings. */
  triple?: boolean;
  /** Whether a string followed by `:` is a property key. */
  keys?: boolean;
  /** Whether a bare word before `:` or `=` at the start of a line is a key (YAML, TOML). */
  bareKeys?: boolean;
}

const LITERAL_SET = set(LITERALS);

const CLIKE: Grammar = { keywords: set(CLIKE_WORDS), line: ["//"], block: true, quotes: "\"'`" };
const PYTHON: Grammar = { keywords: set(PYTHON_WORDS), line: ["#"], block: false, quotes: "\"'", triple: true };
const SHELL: Grammar = { keywords: set(SHELL_WORDS), line: ["#"], block: false, quotes: "\"'" };
const SQL: Grammar = { keywords: set(SQL_WORDS), caseInsensitive: true, line: ["--"], block: true, quotes: "\"'" };
const JSON_G: Grammar = { keywords: new Set(), line: [], block: false, quotes: '"', keys: true };
const JSONC: Grammar = { keywords: new Set(), line: ["//"], block: true, quotes: '"', keys: true };
const YAML: Grammar = { keywords: new Set(), line: ["#"], block: false, quotes: "\"'", keys: true, bareKeys: true };

const GRAMMARS: Record<string, Grammar> = {
  js: CLIKE,
  javascript: CLIKE,
  jsx: CLIKE,
  mjs: CLIKE,
  cjs: CLIKE,
  ts: CLIKE,
  typescript: CLIKE,
  tsx: CLIKE,
  java: CLIKE,
  kotlin: CLIKE,
  kt: CLIKE,
  scala: CLIKE,
  swift: CLIKE,
  c: CLIKE,
  h: CLIKE,
  cpp: CLIKE,
  "c++": CLIKE,
  hpp: CLIKE,
  cs: CLIKE,
  csharp: CLIKE,
  go: CLIKE,
  golang: CLIKE,
  rust: CLIKE,
  rs: CLIKE,
  php: CLIKE,
  dart: CLIKE,
  css: CLIKE,
  scss: CLIKE,
  json: JSON_G,
  jsonc: JSONC,
  json5: JSONC,
  python: PYTHON,
  py: PYTHON,
  ruby: PYTHON,
  rb: PYTHON,
  toml: YAML,
  yaml: YAML,
  yml: YAML,
  sh: SHELL,
  bash: SHELL,
  shell: SHELL,
  zsh: SHELL,
  console: SHELL,
  dockerfile: SHELL,
  sql: SQL,
  postgresql: SQL,
  mysql: SQL,
  sqlite: SQL,
};

/** Language names (lowercased fence info) that render as a unified diff. */
const DIFF_LANGS = new Set(["diff", "patch"]);

const WORD_CHAR = /[A-Za-z0-9_$]/;

/** Tokens of `code` under `grammar`; multi-line tokens (block comments, triple strings) keep their newlines. */
function tokenize(code: string, grammar: Grammar): Token[] {
  const tokens: Token[] = [];
  let plain = "";
  const flush = () => {
    if (plain) tokens.push({ kind: "plain", text: plain });
    plain = "";
  };
  const push = (kind: TokenKind, text: string) => {
    flush();
    tokens.push({ kind, text });
  };
  const n = code.length;
  let i = 0;
  while (i < n) {
    const c = code[i];
    const rest2 = code.slice(i, i + 3);
    // Comments.
    const lineOpener = grammar.line.find((opener) => code.startsWith(opener, i));
    if (lineOpener) {
      // `#` inside a shell word (`$#`, `${#x}`) is not a comment: only at a word boundary.
      if (lineOpener !== "#" || i === 0 || /[\s;]/.test(code[i - 1])) {
        const end = code.indexOf("\n", i);
        const stop = end === -1 ? n : end;
        push("comment", code.slice(i, stop));
        i = stop;
        continue;
      }
    }
    if (grammar.block && c === "/" && code[i + 1] === "*") {
      const end = code.indexOf("*/", i + 2);
      const stop = end === -1 ? n : end + 2;
      push("comment", code.slice(i, stop));
      i = stop;
      continue;
    }
    // Strings.
    if (grammar.quotes.includes(c)) {
      const triple = grammar.triple && rest2 === c.repeat(3);
      let j = i + (triple ? 3 : 1);
      let closed = false;
      for (; j < n; j++) {
        if (code[j] === "\\") {
          j++;
          continue;
        }
        if (triple ? code.startsWith(c.repeat(3), j) : code[j] === c) {
          j += triple ? 3 : 1;
          closed = true;
          break;
        }
        if (!triple && c !== "`" && code[j] === "\n") break;
      }
      // A quote that never closes on its line is not a string (apostrophes in prose, shell text).
      if (!closed && !triple && c !== "`") {
        plain += c;
        i++;
        continue;
      }
      const stop = Math.min(j, n);
      const text = code.slice(i, stop);
      const key = grammar.keys && /^[ \t]*:/.test(code.slice(stop, stop + 8));
      push(key ? "property" : "string", text);
      i = stop;
      continue;
    }
    // Numbers (not inside identifiers).
    if (/[0-9]/.test(c) && (i === 0 || !WORD_CHAR.test(code[i - 1]))) {
      const m = /^(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(code.slice(i, i + 40));
      if (m) {
        push("number", m[0]);
        i += m[0].length;
        continue;
      }
    }
    // Words.
    if (/[A-Za-z_$]/.test(c)) {
      let j = i + 1;
      while (j < n && WORD_CHAR.test(code[j])) j++;
      const word = code.slice(i, j);
      const bare = grammar.caseInsensitive ? word.toLowerCase() : word;
      // YAML/TOML keys: `name:` at a line start.
      if (grammar.bareKeys && /^[ \t]*[:=]/.test(code.slice(j, j + 8)) && /(^|\n)[ \t-]*$/.test(code.slice(Math.max(0, i - 40), i))) {
        push("property", word);
      } else if (LITERAL_SET.has(word) && !grammar.caseInsensitive) {
        push("literal", word);
      } else if (grammar.keywords.has(bare) && code[i - 1] !== ".") {
        push("keyword", word);
      } else {
        plain += word;
      }
      i = j;
      continue;
    }
    plain += c;
    i++;
  }
  flush();
  return tokens;
}

/** Splits tokens at their newlines into per-line token lists. */
function splitLines(tokens: Token[]): Token[][] {
  const lines: Token[][] = [[]];
  for (const token of tokens) {
    const parts = token.text.split("\n");
    parts.forEach((part, index) => {
      if (index > 0) lines.push([]);
      if (part) lines[lines.length - 1].push({ kind: token.kind, text: part });
    });
  }
  return lines;
}

function diffKind(line: string): LineKind {
  if (line.startsWith("@@")) return "hunk";
  if (/^(diff |index |--- |\+\+\+ |new file|deleted file|similarity|rename |old mode|new mode)/.test(line)) return "header";
  if (line.startsWith("+")) return "inserted";
  if (line.startsWith("-")) return "deleted";
  return null;
}

/**
 * `code` as lines of tokens. `lang` is the fence's info string (any case; only its first word counts).
 * Unknown languages, and code over MAX_HIGHLIGHT_CHARS, give plain lines.
 */
export function highlight(code: string, lang: string): HighlightedLine[] {
  const name = lang.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
  const source = code.replace(/\r\n?/g, "\n");
  if (DIFF_LANGS.has(name)) {
    return source.split("\n").map((text) => {
      const line = diffKind(text);
      return { tokens: text ? [{ kind: line === "hunk" || line === "header" ? "meta" : "plain", text }] : [], line };
    });
  }
  const grammar = GRAMMARS[name];
  if (!grammar || source.length > MAX_HIGHLIGHT_CHARS) {
    return source.split("\n").map((text) => ({ tokens: text ? [{ kind: "plain" as const, text }] : [], line: null }));
  }
  return splitLines(tokenize(source, grammar)).map((tokens) => ({ tokens, line: null }));
}
