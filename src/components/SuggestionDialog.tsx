// Backlog requests suggested for a block on the calendar. Accepting one
// fills the block, or swaps out the post that's planned there.

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  backlogApi,
  EMPTY_BLOCK_TITLE,
  postBy,
  shortDate,
  type BacklogItem,
  type BacklogPost,
} from "@/lib/backlog";

/** Mount it when it should open; `onClose` unmounts it. */
export function SuggestionDialog({
  post,
  items,
  onClose,
  onChanged,
}: {
  post: BacklogPost & { backlogItemId: number | null };
  items: BacklogItem[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const empty = post.title === EMPTY_BLOCK_TITLE;
  const day = shortDate(post.scheduledDate);

  async function accept(item: BacklogItem) {
    setSaving(true);
    try {
      if (empty) await backlogApi.place(item.id, post.id);
      else await backlogApi.swap(item.id, post.id, post.title);
      toast.success(empty ? `Placed on ${day}` : `Swapped in. "${post.title}" is in the backlog.`);
      onClose();
    } catch (e) {
      toast.error((e as Error).message);
      setSaving(false);
    }
    onChanged();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[calc(100vw-1rem)] max-w-md sm:max-w-lg max-h-[calc(100vh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {items.length === 1 ? "1 suggestion" : `${items.length} suggestions`} for {day}
          </DialogTitle>
          <DialogDescription>
            {empty
              ? "This block is empty."
              : `"${post.title}" is planned here. If you swap, it goes back to the backlog ${
                  post.backlogItemId == null ? "with its notes" : "as the original request"
                }.`}
          </DialogDescription>
        </DialogHeader>
        <ul className="divide-y">
          {items.map((item) => {
            const by = postBy(item);
            return (
              <li key={item.id} className="flex items-start justify-between gap-4 py-4 first:pt-0 last:pb-0">
                <div className="min-w-0 space-y-1">
                  <p className="font-medium text-tmc-dark">{item.idea}</p>
                  <p className="text-xs text-muted-foreground">
                    {by ? `Post by ${shortDate(by)}` : "No date"}
                  </p>
                  {item.request && (
                    <p className="whitespace-pre-wrap break-words border-l-2 border-tmc-gold/60 pl-3 text-sm">
                      {item.request}
                    </p>
                  )}
                </div>
                <Button
                  size="sm"
                  disabled={saving}
                  onClick={() => void accept(item)}
                  className="shrink-0 bg-tmc-gold text-tmc-dark hover:bg-tmc-gold-dark"
                >
                  {empty ? "Place here" : "Swap in"}
                </Button>
              </li>
            );
          })}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
