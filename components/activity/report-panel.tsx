"use client";

import { useState } from "react";
import { Maximize2Icon } from "lucide-react";
import { RichText } from "@/components/board/rich-text";
import { CopyButton } from "@/components/board/code-changes";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

type View = "rendered" | "raw";

const VIEWS: readonly { id: View; label: string }[] = [
  { id: "rendered", label: "Rendered" },
  { id: "raw", label: "Raw" },
];

/** Agent text as Markdown (headings, lists, tables, code with colours, images) or as it was written. */
function Body({ text, view, className }: { text: string; view: View; className?: string }) {
  return view === "rendered" ? (
    <RichText text={text} className={cn("text-sm leading-relaxed", className)} />
  ) : (
    <pre className={cn("font-mono text-xs leading-relaxed break-words whitespace-pre-wrap", className)}>{text}</pre>
  );
}

/**
 * A block of agent text (final report, live output, assignment, error) with a Rendered / Raw switch,
 * copy, and a full-size reader. `tone="error"` starts on Raw (stack traces read better as written).
 */
export function ReportPanel({
  title,
  text,
  tone = "default",
  maxHeightClass = "max-h-[28rem]",
}: {
  title: string;
  text: string;
  tone?: "default" | "error";
  maxHeightClass?: string;
}) {
  const [view, setView] = useState<View>(tone === "error" ? "raw" : "rendered");
  const [open, setOpen] = useState(false);
  return (
    <div
      className={cn(
        "min-w-0 overflow-hidden rounded-md border",
        tone === "error" ? "border-destructive/30 bg-destructive/5" : "bg-card",
      )}
    >
      <div className="flex items-center gap-1 border-b bg-muted/40 py-0.5 pr-0.5 pl-3">
        <h4 className={cn("min-w-0 flex-1 truncate text-xs font-medium", tone === "error" && "text-destructive")}>{title}</h4>
        <div role="group" aria-label={`${title} view`} className="inline-flex shrink-0 rounded-md bg-muted p-0.5">
          {VIEWS.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={view === option.id}
              onClick={() => setView(option.id)}
              className={cn(
                "h-7 rounded-sm px-2 text-xs font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 max-md:h-9",
                view === option.id ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
        <CopyButton text={text} label={`Copy ${title.toLowerCase()}`} />
        <Button
          variant="ghost"
          size="icon-xs"
          className="shrink-0 text-muted-foreground max-md:size-9"
          aria-label={`Open ${title.toLowerCase()} full size`}
          title="Open full size"
          onClick={() => setOpen(true)}
        >
          <Maximize2Icon />
        </Button>
      </div>
      <div tabIndex={0} className={cn("overflow-auto p-3 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset", maxHeightClass)}>
        <Body text={text} view={view} />
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex max-h-[90dvh] grid-cols-1 flex-col sm:max-w-3xl">
          <DialogTitle className="pr-8">{title}</DialogTitle>
          <DialogDescription className="sr-only">{title} in full</DialogDescription>
          <div className="min-h-0 flex-1 overflow-auto">
            <Body text={text} view={view} />
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/**
 * Agent text inside a list row (activity log): clamped to a few lines with a fade, "Show more" to
 * read it all. Short text shows whole.
 */
export function ClampedMarkdown({ text, tone = "default" }: { text: string; tone?: "default" | "error" }) {
  const [expanded, setExpanded] = useState(false);
  const long = text.length > 280 || text.split("\n").length > 6;
  return (
    <div className="min-w-0">
      <div
        className={cn(
          "relative min-w-0 overflow-hidden",
          long && !expanded && "max-h-32 [mask-image:linear-gradient(to_bottom,black_65%,transparent)]",
          tone === "error" && "text-destructive",
        )}
      >
        {tone === "error" ? (
          <pre className="font-mono text-xs leading-relaxed break-words whitespace-pre-wrap">{text}</pre>
        ) : (
          <RichText text={text} className="text-sm leading-relaxed" />
        )}
      </div>
      {long && (
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          className="mt-1 rounded-sm text-xs font-medium text-muted-foreground underline-offset-2 outline-none hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 max-md:min-h-9"
        >
          {expanded ? "Show less" : "Show more"}
        </button>
      )}
    </div>
  );
}
