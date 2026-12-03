"use client";

import { useMemo, useState } from "react";
import { ChevronDownIcon, ChevronUpIcon } from "lucide-react";
import { CopyButton } from "@/components/board/code-changes";
import { highlight, type LineKind, type TokenKind } from "@/lib/markdown/highlight";
import { cn } from "@/lib/utils";

/** Lines shown before a long block collapses behind "Show all". */
const COLLAPSE_LINES = 24;

const TOKEN_CLASS: Record<TokenKind, string> = {
  plain: "",
  comment: "text-muted-foreground italic",
  string: "text-emerald-700 dark:text-emerald-400",
  number: "text-amber-700 dark:text-amber-400",
  keyword: "text-violet-700 dark:text-violet-400",
  literal: "text-sky-700 dark:text-sky-400",
  property: "text-sky-700 dark:text-sky-300",
  meta: "text-muted-foreground",
};

const LINE_CLASS: Record<Exclude<LineKind, null>, string> = {
  inserted: "bg-success/15",
  deleted: "bg-destructive/15",
  hunk: "bg-primary/10",
  header: "",
};

/**
 * A fenced code block: language label, copy button, syntax colours (comments, strings, numbers,
 * keywords, JSON keys), green/red lines for diffs, and long blocks collapsed to their first lines.
 */
export function CodeBlock({ text, lang }: { text: string; lang: string }) {
  const lines = useMemo(() => highlight(text, lang), [text, lang]);
  const [expanded, setExpanded] = useState(false);
  const collapsible = lines.length > COLLAPSE_LINES + 4;
  const shown = collapsible && !expanded ? lines.slice(0, COLLAPSE_LINES) : lines;
  const label = lang.trim().split(/\s+/)[0] ?? "";
  return (
    <div className="max-w-full min-w-0 overflow-hidden rounded-md border bg-foreground/[0.04]">
      <div className="flex items-center justify-between gap-2 border-b bg-foreground/[0.04] py-0.5 pr-0.5 pl-2.5">
        <span className="font-mono text-[0.7rem] leading-none text-muted-foreground select-none">{label || "text"}</span>
        <CopyButton text={text} label="Copy code" />
      </div>
      <pre className="max-w-full overflow-x-auto py-2 font-mono text-xs leading-relaxed whitespace-pre">
        <code className="block min-w-full w-max">
          {shown.map((line, index) => (
            <span key={index} className={cn("block px-2.5", line.line && LINE_CLASS[line.line])}>
              {line.tokens.length === 0
                ? " "
                : line.tokens.map((token, t) => (
                    <span key={t} className={TOKEN_CLASS[token.kind] || undefined}>
                      {token.text}
                    </span>
                  ))}
            </span>
          ))}
        </code>
      </pre>
      {collapsible && (
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          className="flex w-full items-center justify-center gap-1 border-t py-1.5 text-xs text-muted-foreground outline-none hover:bg-foreground/[0.04] hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 max-md:min-h-11"
        >
          {expanded ? <ChevronUpIcon className="size-3.5" /> : <ChevronDownIcon className="size-3.5" />}
          {expanded ? "Show less" : `Show all ${lines.length} lines`}
        </button>
      )}
    </div>
  );
}
