"use client";

import { useEffect, useMemo, useRef, useState, type DragEvent as ReactDragEvent, type ReactNode, type RefObject } from "react";
import { ArrowUp, Bot, CheckCheck, CircleCheck, Clock, Loader2, MessageSquare, Paperclip, Square, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { AttachmentViewer } from "@/components/attachment-viewer";
import { appFileOf, type Attachment } from "@/components/viewer/common";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { Textarea } from "@/components/ui/textarea";
import { VoiceInputButton } from "@/components/voice-input-button";
import { modKeyLabel } from "@/lib/hotkeys";
import { cn } from "@/lib/utils";
import type { Comment, ProjectFileHit, Run, SteerState, Task } from "@/lib/types";
import { api } from "@/lib/api-client";
import {
  attachmentLink,
  attachmentName,
  buildCommentBody,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS,
  MAX_COMMENT_CHARS,
  uploadFileName,
} from "@/lib/composer-attachments";
import { ComposerAttachmentStrip, type PendingAttachment } from "@/components/board/composer-attachments";
import { useComposerAutocomplete } from "@/components/board/composer-autocomplete";
import { errorMessage, formatDateTime, formatRelative, useNow } from "@/components/board/format";
import { RichText } from "@/components/board/rich-text";
import { parseRunReport, RunReport } from "@/components/board/run-report";

/** Enlarges the touch target of a compact control without changing its layout (44px tall on phones). */
const HIT_AREA = "relative after:absolute after:-inset-x-1 after:-inset-y-3 max-md:after:-inset-y-3.5";

function composerHint(task: Task): string {
  if (task.agentState === "running") return "Messages go straight to the running agent";
  if (task.agentState === "queued") return "Feedback will be included when the agent starts";
  if (task.status === "done") return "Sending feedback reopens this card and the agent continues";
  if (task.status === "todo") return "Feedback will be included when the agent starts";
  return "Sending feedback resumes the agent with your notes";
}

/** Resolved / Open state of a feedback comment, with the toggle. */
function ResolveControls({
  comment,
  now,
  onSetResolved,
}: {
  comment: Comment;
  now: number;
  onSetResolved: (comment: Comment, resolved: boolean) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const toggle = async (resolved: boolean) => {
    setBusy(true);
    await onSetResolved(comment, resolved);
    setBusy(false);
  };

  return comment.resolved ? (
    <>
      <span
        className="inline-flex items-center gap-1 font-medium text-success"
        title={comment.resolvedAt ? formatDateTime(comment.resolvedAt) : undefined}
      >
        <CircleCheck className="size-3.5" />
        Resolved{comment.resolvedAt ? ` ${formatRelative(comment.resolvedAt, now)}` : ""}
      </span>
      <button
        type="button"
        disabled={busy}
        onClick={() => void toggle(false)}
        className={cn(
          HIT_AREA,
          "inline-flex items-center gap-1 rounded font-medium text-foreground/70 underline-offset-2 hover:text-foreground hover:underline disabled:opacity-50",
        )}
      >
        <Undo2 className="size-3.5" />
        Reopen
      </button>
    </>
  ) : (
    <>
      <Badge
        variant="outline"
        className="border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
      >
        Open
      </Badge>
      <button
        type="button"
        disabled={busy}
        onClick={() => void toggle(true)}
        className={cn(
          HIT_AREA,
          "inline-flex items-center gap-1 rounded font-medium text-foreground/70 underline-offset-2 hover:text-foreground hover:underline disabled:opacity-50",
        )}
      >
        <CircleCheck className="size-3.5" />
        Resolve
      </button>
    </>
  );
}

const STEER_LABEL: Record<SteerState, string> = {
  sent: "Sent to the running agent",
  delivered: "Agent received it",
  deferred: "Picked up by the next run",
};

/** Where a comment steered into the running agent is: sent, received by the agent, or deferred. */
function SteerStatus({ state }: { state: SteerState }) {
  return (
    <span
      role="status"
      className={cn("inline-flex items-center gap-1 font-medium", state === "delivered" ? "text-primary" : "text-muted-foreground")}
    >
      {state === "sent" && (
        <span aria-hidden className="relative flex size-3.5 items-center justify-center">
          <span className="size-1.5 rounded-full bg-primary animate-breathe motion-reduce:animate-none" />
        </span>
      )}
      {state === "delivered" && <CheckCheck aria-hidden className="size-3.5" />}
      {state === "deferred" && <Clock aria-hidden className="size-3.5" />}
      {STEER_LABEL[state]}
    </span>
  );
}

export function CommentItem({
  comment,
  now,
  cards,
  runs,
  steer,
  onOpenCard,
  onSetResolved,
  onAttachmentFeedback,
}: {
  comment: Comment;
  now: number;
  cards: Task[];
  runs: Run[];
  /** Live delivery state when the comment was steered into the running agent. */
  steer: SteerState | undefined;
  onOpenCard: (taskId: string) => void;
  onSetResolved: (comment: Comment, resolved: boolean) => Promise<void>;
  onAttachmentFeedback: (attachment: Attachment) => void;
}) {
  const steerStatus = steer && !comment.resolved ? <SteerStatus state={steer} /> : null;
  const report = useMemo(() => parseRunReport(comment, runs), [comment, runs]);
  const time = (
    <time dateTime={comment.createdAt} title={formatDateTime(comment.createdAt)}>
      {formatRelative(comment.createdAt, now)}
    </time>
  );

  if (comment.author === "agent") {
    const body = report ? report.body : comment.body;
    return (
      <li className="flex animate-fade-in-soft gap-2.5 pr-2 sm:pr-8">
        <Avatar size="sm" className="mt-0.5 shrink-0">
          <AvatarFallback className="bg-foreground text-background">
            <Bot className="size-3.5" />
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <div className="flex min-h-6 items-baseline gap-2 text-xs">
            <span className="font-semibold text-foreground">Agent</span>
            <span className="text-muted-foreground tabular-nums">{time}</span>
          </div>
          {body.trim() && (
            <div className="mt-1 min-w-0 rounded-2xl rounded-tl-md border bg-card px-3.5 py-2.5 text-sm leading-relaxed shadow-xs [overflow-wrap:anywhere]">
              <RichText
                text={body}
                images={report && report.screenshots.length > 0 ? "chip" : "thumbnail"}
                onAttachmentFeedback={onAttachmentFeedback}
              />
            </div>
          )}
          {report && <RunReport report={report} onFeedback={onAttachmentFeedback} />}
        </div>
      </li>
    );
  }

  if (comment.fromTaskId) {
    // A message from another card's agent: feedback this card's agent must address.
    const sender = cards.find((card) => card.id === comment.fromTaskId);
    return (
      <li className="flex animate-fade-in-soft gap-2.5 pr-6 sm:pr-12">
        <Avatar size="sm" className="mt-0.5 shrink-0">
          <AvatarFallback className="bg-primary text-primary-foreground">
            <Bot className="size-3.5" />
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <div className="flex min-h-6 min-w-0 items-baseline gap-2 text-xs">
            {sender ? (
              <span className="flex min-w-0 items-baseline gap-1 font-semibold text-primary">
                <span className="shrink-0">Agent ·</span>
                <button
                  type="button"
                  onClick={() => onOpenCard(sender.id)}
                  title={`Open “${sender.title}”`}
                  className={cn(
                    HIT_AREA,
                    "min-w-0 rounded text-left break-words underline-offset-2 hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
                  )}
                >
                  {sender.title}
                </button>
              </span>
            ) : (
              <span className="font-semibold text-primary">Another agent</span>
            )}
            <span className="shrink-0 text-muted-foreground tabular-nums">{time}</span>
          </div>
          <div
            className={cn(
              "mt-1 rounded-2xl rounded-tl-md border border-primary/30 bg-primary/5 px-3.5 py-2.5 text-sm leading-relaxed [overflow-wrap:anywhere] dark:bg-primary/10",
              comment.resolved && "text-muted-foreground",
            )}
          >
            <RichText text={comment.body} onAttachmentFeedback={onAttachmentFeedback} />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {steerStatus}
            <ResolveControls comment={comment} now={now} onSetResolved={onSetResolved} />
          </div>
        </div>
      </li>
    );
  }

  return (
    <li className="flex animate-fade-in-soft flex-col items-end pl-8 sm:pl-16">
      <div className="flex min-h-6 items-baseline gap-2 text-xs">
        <span className="font-semibold text-foreground">You</span>
        <span className="text-muted-foreground tabular-nums">{time}</span>
      </div>
      <div
        className={cn(
          "mt-1 max-w-full min-w-0 rounded-2xl rounded-tr-md bg-muted px-3.5 py-2.5 text-sm leading-relaxed [overflow-wrap:anywhere]",
          comment.resolved && "text-muted-foreground",
        )}
      >
        <RichText text={comment.body} onAttachmentFeedback={onAttachmentFeedback} />
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-xs text-muted-foreground">
        {steerStatus}
        <ResolveControls comment={comment} now={now} onSetResolved={onSetResolved} />
      </div>
    </li>
  );
}

const NO_RUNS: Run[] = [];

export function useFeedbackComposer({
  task,
  onSend,
  boardId,
  onPickFile,
  onStop,
  stopping,
  floating,
  onSent,
}: {
  task: Task;
  /** Resolves true when the comment was posted. */
  onSend: (body: string) => Promise<boolean>;
  /** Enables "/" skills and "@" project-file completion in the composer. */
  boardId?: string;
  /** Called when an "@" file or directory is picked in the composer. */
  onPickFile?: (hit: ProjectFileHit) => void;
  /** Shows a Stop button beside Send while the task's agent is active. */
  onStop?: () => void;
  stopping?: boolean;
  /** Rendered just above the composer's top edge, centered (e.g. "Jump to latest"). */
  floating?: ReactNode;
  /** Called after a comment was posted. */
  onSent?: () => void;
}): { form: ReactNode; formRef: RefObject<HTMLFormElement | null>; quote: (attachment: Attachment) => void } {
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  /** Files are being uploaded (the first part of a send). */
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  /** Mirror of `attachments` for handlers and unmount cleanup that must not read a stale render. */
  const attachmentsRef = useRef<PendingAttachment[]>([]);
  const nextAttachmentId = useRef(0);
  /** Upload names fixed per attachment and the ones already uploaded, so a retried send reuses them. */
  const uploadNames = useRef(new Map<string, string>());
  const uploaded = useRef(new Set<string>());
  const fileInputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  /** Bumped to focus the composer (caret at the end) after a quote was inserted. */
  const [focusRequest, setFocusRequest] = useState(0);
  // Platform modifier for the send shortcut hint; read after mount (navigator isn't there on the server).
  const [modKey, setModKey] = useState("Ctrl");
  useEffect(() => setModKey(modKeyLabel()), []);
  const slash = useComposerAutocomplete(textareaRef, body, setBody, {
    enabled: Boolean(boardId) && !sending,
    boardId: boardId ?? null,
    onPickFile,
  });
  const agentActive = task.agentState === "running" || task.agentState === "queued";

  useEffect(() => {
    const area = textareaRef.current;
    if (focusRequest === 0 || !area) return;
    area.focus();
    area.setSelectionRange(area.value.length, area.value.length);
    area.scrollIntoView({ block: "nearest" });
  }, [focusRequest]);

  /** Quote a screenshot/file in the composer so the next feedback refers to it. */
  const quote = (attachment: Attachment) => {
    const line = `> re: ${appFileOf(attachment.url)?.name ?? attachment.url}\n`;
    setBody((current) => (current.trim() ? `${current.trimEnd()}\n\n${line}` : line));
    setFocusRequest((n) => n + 1);
  };

  useEffect(
    () => () => {
      for (const attachment of attachmentsRef.current) {
        if (attachment.previewUrl) URL.revokeObjectURL(attachment.previewUrl);
      }
    },
    [],
  );

  const setPending = (next: PendingAttachment[]) => {
    attachmentsRef.current = next;
    setAttachments(next);
  };

  const releaseAttachment = (attachment: PendingAttachment) => {
    if (attachment.previewUrl) URL.revokeObjectURL(attachment.previewUrl);
    uploadNames.current.delete(attachment.id);
    uploaded.current.delete(attachment.id);
  };

  const removeAttachment = (id: string) => {
    const removed = attachmentsRef.current.find((attachment) => attachment.id === id);
    if (removed) releaseAttachment(removed);
    setPending(attachmentsRef.current.filter((attachment) => attachment.id !== id));
  };

  /** Queue files (picked, pasted or dropped) for the next message, within the size and count limits. */
  const addFiles = (files: File[], pasted = false) => {
    if (sending || files.length === 0) return;
    const accepted: PendingAttachment[] = [];
    const tooBig: string[] = [];
    const empty: string[] = [];
    let overflow = 0;
    for (const file of files) {
      const name = attachmentName(file, pasted);
      if (file.size === 0) empty.push(name);
      else if (file.size > MAX_ATTACHMENT_BYTES) tooBig.push(name);
      else if (attachmentsRef.current.length + accepted.length >= MAX_ATTACHMENTS) overflow++;
      else {
        nextAttachmentId.current += 1;
        accepted.push({
          id: `attachment-${nextAttachmentId.current}`,
          file,
          name,
          previewUrl: file.type.startsWith("image/") ? URL.createObjectURL(file) : null,
        });
      }
    }
    if (tooBig.length > 0) {
      const limit = `${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB`;
      toast.error(tooBig.length === 1 ? `${tooBig[0]} is larger than ${limit}` : `${tooBig.length} files are larger than ${limit}`);
    }
    if (empty.length > 0) {
      toast.error(empty.length === 1 ? `${empty[0]} is empty` : `${empty.length} files are empty`);
    }
    if (overflow > 0) toast.error(`At most ${MAX_ATTACHMENTS} files can be attached to one message`);
    if (accepted.length > 0) setPending([...attachmentsRef.current, ...accepted]);
  };

  const send = async () => {
    const text = body.trim();
    const files = attachmentsRef.current;
    if ((!text && files.length === 0) || sending) return;
    setSending(true);
    try {
      const now = new Date();
      files.forEach((attachment, index) => {
        if (!uploadNames.current.has(attachment.id)) {
          uploadNames.current.set(attachment.id, uploadFileName(attachment.name, index + 1, now));
        }
      });
      const message = buildCommentBody(
        text,
        files.map((attachment) => attachmentLink(task.id, attachment.name, uploadNames.current.get(attachment.id) ?? "")),
      );
      if (message.length > MAX_COMMENT_CHARS) {
        toast.error(`The message is too long (${message.length} of ${MAX_COMMENT_CHARS} characters)`);
        return;
      }
      setUploading(true);
      try {
        for (const attachment of files) {
          if (uploaded.current.has(attachment.id)) continue;
          await api.files.upload("tasks", task.id, attachment.file, uploadNames.current.get(attachment.id) ?? "");
          uploaded.current.add(attachment.id);
        }
      } finally {
        setUploading(false);
      }
      if (await onSend(message)) {
        setBody("");
        for (const attachment of files) releaseAttachment(attachment);
        setPending([]);
        onSent?.();
      }
    } catch (err) {
      toast.error("Couldn't send the message", { description: errorMessage(err) });
    } finally {
      setSending(false);
    }
  };

  const hasFiles = (event: ReactDragEvent) => Array.from(event.dataTransfer.types).includes("Files");

  const form = (
    <div className="sticky bottom-0 z-10">
      {floating && (
        <div className="pointer-events-none absolute inset-x-0 bottom-full mb-3 flex justify-center">
          <div className="pointer-events-auto">{floating}</div>
        </div>
      )}
      <form
        ref={formRef}
        data-vaul-no-drag
        className={cn(
          "glass-edge border-t bg-popover/95 px-4 pt-3 pb-3 backdrop-blur transition-colors supports-backdrop-filter:bg-popover/80 md:px-5",
          dragging && "bg-primary/10 ring-2 ring-primary/60 ring-inset",
        )}
        onDragOver={(event) => {
          if (!hasFiles(event)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = sending ? "none" : "copy";
          setDragging(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={(event) => {
          if (!hasFiles(event)) return;
          event.preventDefault();
          setDragging(false);
          addFiles(Array.from(event.dataTransfer.files));
        }}
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <ComposerAttachmentStrip attachments={attachments} onRemove={removeAttachment} disabled={sending} />
        {/* `relative` anchors the word ghost on the textarea. */}
        <div className="flex items-end gap-2 rounded-2xl border bg-background p-1.5 pl-1 shadow-xs transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
          <div className="relative min-w-0 flex-1">
            <Textarea
              ref={textareaRef}
              value={body}
              rows={1}
              disabled={sending}
              placeholder={boardId ? "Message the agent — type @ to mention a file…" : "Leave feedback for the agent…"}
              aria-label="Feedback"
              aria-autocomplete={boardId ? "list" : undefined}
              aria-expanded={boardId ? slash.open : undefined}
              data-suggesting={slash.suggesting || undefined}
              className="max-h-40 min-h-11 resize-none border-0 bg-transparent px-2.5 py-2.5 text-base shadow-none focus-visible:ring-0 md:min-h-9 md:py-2 md:text-sm dark:bg-transparent"
              onChange={(event) => setBody(event.target.value)}
              onPaste={(event) => {
                // Screenshots and copied files arrive as clipboard files; plain text pastes are left alone.
                const files = Array.from(event.clipboardData.files);
                if (files.length === 0) return;
                event.preventDefault();
                addFiles(files, true);
              }}
              onSelect={slash.onSelect}
              onKeyDown={(event) => {
                if (slash.onKeyDown(event)) return;
                if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                  event.preventDefault();
                  void send();
                }
              }}
            />
            {slash.ghost}
          </div>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            hidden
            tabIndex={-1}
            onChange={(event) => {
              addFiles(Array.from(event.target.files ?? []));
              event.target.value = "";
            }}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={sending || attachments.length >= MAX_ATTACHMENTS}
            aria-label="Attach files"
            title="Attach files"
            className="size-11 shrink-0 rounded-xl pressable-icon md:size-9"
            onClick={() => fileInputRef.current?.click()}
          >
            <Paperclip />
          </Button>
          <VoiceInputButton className="size-11 rounded-xl md:size-9" value={body} onChange={setBody} disabled={sending} />
          {onStop && agentActive && (
            <Button
              type="button"
              variant="outline"
              size="icon"
              disabled={stopping}
              onClick={onStop}
              aria-label="Stop agent"
              title="Stop agent"
              className="size-11 shrink-0 rounded-xl pressable-icon md:size-9"
            >
              <Square />
            </Button>
          )}
          <Button
            type="submit"
            size="icon"
            disabled={(!body.trim() && attachments.length === 0) || sending}
            aria-label="Send feedback"
            title={`Send (${modKey}+Enter)`}
            className="size-11 shrink-0 rounded-xl pressable-icon md:size-9"
          >
            {uploading ? <Loader2 className="animate-spin" /> : <ArrowUp />}
          </Button>
        </div>
        {(slash.suggestion || slash.menu) && (
          <div className="mt-1.5 flex flex-col gap-1.5">
            {slash.suggestion}
            {slash.menu}
          </div>
        )}
        <p className="mt-1.5 flex items-center justify-between gap-3 px-1 text-xs text-muted-foreground">
          <span className="min-w-0">{uploading ? "Uploading files…" : composerHint(task)}</span>
          <span className="flex shrink-0 items-center gap-1 max-md:hidden" aria-hidden>
            <KbdGroup>
              <Kbd>{modKey}</Kbd>
              <Kbd>↵</Kbd>
            </KbdGroup>
            to send
          </span>
        </p>
      </form>
    </div>
  );

  return { form, formRef, quote };
}

export function CommentThread({
  task,
  comments,
  cards,
  runs = NO_RUNS,
  steerStates,
  onOpenCard,
  onSend,
  onSetResolved,
  boardId,
  onPickFile,
}: {
  task: Task;
  /** Oldest first. */
  comments: Comment[];
  /** Cards of the board, to name the sender of agent-to-agent messages. */
  cards: Task[];
  /** The card's runs: matches the agent's result comments for the Report card (duration, outcome). */
  runs?: Run[];
  /** Live delivery state of comments steered into the running agent, by comment id. */
  steerStates?: ReadonlyMap<string, SteerState>;
  onOpenCard: (taskId: string) => void;
  /** Resolves true when the comment was posted. */
  onSend: (body: string) => Promise<boolean>;
  onSetResolved: (comment: Comment, resolved: boolean) => Promise<void>;
  /** Enables "/" skills and "@" project-file completion in the composer (the Review tab's chat). */
  boardId?: string;
  /** Called when an "@" file or directory is picked in the composer. */
  onPickFile?: (hit: ProjectFileHit) => void;
}) {
  const now = useNow();
  const { form, quote } = useFeedbackComposer({ task, onSend, boardId, onPickFile });

  return (
    <div className="flex min-h-full flex-col">
      {comments.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-12 text-center">
          <span className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <MessageSquare className="size-5" />
          </span>
          <p className="text-sm font-medium">No activity yet</p>
          <p className="max-w-xs text-sm text-muted-foreground">
            Leave feedback for the agent below — the agent&apos;s replies show up here too.
          </p>
        </div>
      ) : (
        <ol className="flex flex-1 flex-col gap-5 px-4 py-5 md:px-5">
          {comments.map((comment) => (
            <CommentItem
              key={comment.id}
              comment={comment}
              now={now}
              cards={cards}
              runs={runs}
              steer={steerStates?.get(comment.id)}
              onOpenCard={onOpenCard}
              onSetResolved={onSetResolved}
              onAttachmentFeedback={quote}
            />
          ))}
        </ol>
      )}
      <AttachmentViewer />

      {form}
    </div>
  );
}
