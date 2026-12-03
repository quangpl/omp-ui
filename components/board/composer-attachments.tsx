"use client";

import { FileText, X } from "lucide-react";
import { formatSize } from "@/components/viewer/common";

/** A file waiting in the composer to be uploaded with the next message. */
export type PendingAttachment = {
  id: string;
  file: File;
  /** Name the file is shown and linked under. */
  name: string;
  /** Object URL of an image's thumbnail; revoked by the owner when the attachment goes away. */
  previewUrl: string | null;
};

/** Thumbnails / name chips of the files attached to the draft, each with a remove button. */
export function ComposerAttachmentStrip({
  attachments,
  onRemove,
  disabled,
}: {
  attachments: PendingAttachment[];
  onRemove: (id: string) => void;
  disabled?: boolean;
}) {
  if (attachments.length === 0) return null;
  return (
    <ul aria-label="Attached files" className="mb-2 flex flex-wrap gap-2">
      {attachments.map((attachment) => (
        <li
          key={attachment.id}
          className="relative flex h-14 min-w-0 max-w-full items-center gap-2 rounded-xl border bg-background pr-9 pl-1.5 shadow-xs max-md:pr-12"
        >
          {attachment.previewUrl ? (
            // biome-ignore lint/performance/noImgElement: a local object URL, not an optimisable asset
            <img src={attachment.previewUrl} alt="" className="size-11 shrink-0 rounded-lg bg-muted object-cover" />
          ) : (
            <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
              <FileText className="size-5" aria-hidden />
            </span>
          )}
          <span className="min-w-0 max-w-48 text-xs leading-tight">
            <span className="block truncate font-medium" title={attachment.name}>
              {attachment.name}
            </span>
            <span className="text-muted-foreground">{formatSize(attachment.file.size)}</span>
          </span>
          <button
            type="button"
            disabled={disabled}
            aria-label={`Remove ${attachment.name}`}
            title="Remove"
            className="absolute top-1/2 right-1 flex size-7 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 max-md:size-11"
            onClick={() => onRemove(attachment.id)}
          >
            <X className="size-4" aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}
