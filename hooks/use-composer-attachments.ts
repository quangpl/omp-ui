"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { PendingAttachment } from "@/components/board/composer-attachments";
import { MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS, attachmentName } from "@/lib/composer-attachments";

/** Files queued in a composer (picked, pasted or dropped) within the size and count limits. */
export function useComposerAttachments() {
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  /** Mirror of `attachments` for handlers and unmount cleanup that must not read a stale render. */
  const ref = useRef<PendingAttachment[]>([]);
  const nextId = useRef(0);

  const set = (next: PendingAttachment[]) => {
    ref.current = next;
    setAttachments(next);
  };

  useEffect(
    () => () => {
      for (const attachment of ref.current) if (attachment.previewUrl) URL.revokeObjectURL(attachment.previewUrl);
    },
    [],
  );

  const add = useCallback((files: File[], pasted = false) => {
    if (files.length === 0) return;
    const accepted: PendingAttachment[] = [];
    const tooBig: string[] = [];
    const empty: string[] = [];
    let overflow = 0;
    for (const file of files) {
      const name = attachmentName(file, pasted);
      if (file.size === 0) empty.push(name);
      else if (file.size > MAX_ATTACHMENT_BYTES) tooBig.push(name);
      else if (ref.current.length + accepted.length >= MAX_ATTACHMENTS) overflow++;
      else {
        nextId.current += 1;
        accepted.push({
          id: `attachment-${nextId.current}`,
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
    if (empty.length > 0) toast.error(empty.length === 1 ? `${empty[0]} is empty` : `${empty.length} files are empty`);
    if (overflow > 0) toast.error(`At most ${MAX_ATTACHMENTS} files can be attached`);
    if (accepted.length > 0) set([...ref.current, ...accepted]);
  }, []);

  const remove = useCallback((id: string) => {
    const removed = ref.current.find((attachment) => attachment.id === id);
    if (removed?.previewUrl) URL.revokeObjectURL(removed.previewUrl);
    set(ref.current.filter((attachment) => attachment.id !== id));
  }, []);

  const clear = useCallback(() => {
    for (const attachment of ref.current) if (attachment.previewUrl) URL.revokeObjectURL(attachment.previewUrl);
    set([]);
  }, []);

  return { attachments, add, remove, clear };
}
