// Add or edit a content backlog item. Used by the Content page and by
// "Send to backlog" on client requests.

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  backlogApi,
  defaultPriority,
  PRIORITY_LABELS,
  type BacklogClient,
  type BacklogFields,
  type BacklogItem,
  type BacklogPriority,
} from "@/lib/backlog";

export type BacklogPrefill = Pick<
  BacklogFields,
  "clientId" | "idea" | "request" | "eventDate" | "sourceTitle" | "sourceDate"
> & { submissionId: number };

/** Mount it when it should open; `onClose` unmounts it. */
export function BacklogItemDialog({
  item,
  prefill,
  clients,
  onClose,
  onSaved,
}: {
  item?: BacklogItem;
  prefill?: BacklogPrefill;
  clients: BacklogClient[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const start = item ?? prefill;
  const [form, setForm] = useState({
    clientId: start?.clientId ?? null,
    idea: start?.idea ?? "",
    request: start?.request ?? "",
    eventDate: start?.eventDate ?? "",
    postByDate: item?.postByDate ?? "",
    noDateNeeded: item?.noDateNeeded ?? false,
    priority: item?.priority ?? null,
    heavyPromotion: item?.heavyPromotion ?? false,
    postCount: item?.postCount != null ? String(item.postCount) : "",
    sourceTitle: start?.sourceTitle ?? "",
    sourceDate: start?.sourceDate ?? "",
    sourceUrl: item?.sourceUrl ?? "",
  });
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  const fromPortal = prefill != null || item?.sourceType === "portal";
  const dated = form.eventDate !== "" || form.postByDate !== "";
  const automatic = defaultPriority({
    request: form.request,
    eventDate: form.eventDate || null,
    postByDate: form.postByDate || null,
  });
  // A client who has left is only offered if the item is already theirs.
  const options = clients.filter((c) => c.isActive || c.id === item?.clientId);

  async function save() {
    if (form.clientId == null) return void toast.error("Pick a client");
    if (!form.idea.trim()) return void toast.error("Give the idea a short title");
    const fields: BacklogFields = {
      clientId: form.clientId,
      idea: form.idea,
      request: form.request || null,
      eventDate: form.eventDate || null,
      postByDate: form.postByDate || null,
      noDateNeeded: !dated && form.noDateNeeded,
      priority: form.priority,
      heavyPromotion: form.heavyPromotion,
      postCount: form.postCount === "" ? null : Number(form.postCount),
      sourceTitle: form.sourceTitle || null,
      sourceDate: form.sourceDate || null,
      sourceUrl: form.sourceUrl || null,
    };
    setSaving(true);
    try {
      if (item) await backlogApi.update(item.id, fields);
      else await backlogApi.create({ ...fields, submissionId: prefill?.submissionId });
      toast.success(item ? "Saved" : "Added to the backlog");
      onSaved();
      onClose();
    } catch (e) {
      toast.error((e as Error).message);
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[calc(100vw-1rem)] max-w-md sm:max-w-lg max-h-[calc(100vh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{item ? "Edit backlog item" : "Add to backlog"}</DialogTitle>
          <DialogDescription>
            It stays in the backlog until it's posted or dropped.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="bl-client">Client</Label>
            <Select
              value={form.clientId != null ? String(form.clientId) : ""}
              onValueChange={(v) => set({ clientId: Number(v) })}
            >
              <SelectTrigger id="bl-client" className="w-full">
                <SelectValue placeholder="Pick a client" />
              </SelectTrigger>
              <SelectContent>
                {options.map((c) => (
                  <SelectItem key={c.id} value={String(c.id)}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="bl-idea">Idea</Label>
            <Input
              id="bl-idea"
              value={form.idea}
              maxLength={200}
              onChange={(e) => set({ idea: e.target.value })}
              placeholder="Short title, used as the post's title"
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="bl-request">Client's request</Label>
            <textarea
              id="bl-request"
              value={form.request}
              maxLength={5000}
              onChange={(e) => set({ request: e.target.value })}
              rows={3}
              className="w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm"
              placeholder="As close to their own words as you can. Leave blank if it's our idea."
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bl-event">Event date</Label>
            <Input
              id="bl-event"
              type="date"
              value={form.eventDate}
              onChange={(e) => set({ eventDate: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bl-postby">Post by</Label>
            <Input
              id="bl-postby"
              type="date"
              value={form.postByDate}
              onChange={(e) => set({ postByDate: e.target.value })}
            />
            <p className="text-[11px] text-muted-foreground">
              {form.eventDate && !form.postByDate
                ? "Blank uses the event date."
                : "The last day it's still useful."}
            </p>
          </div>
          {!dated && (
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input
                type="checkbox"
                checked={form.noDateNeeded}
                onChange={(e) => set({ noDateNeeded: e.target.checked })}
              />
              No date needed, it can go out any time
            </label>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="bl-priority">Priority</Label>
            <Select
              value={form.priority ?? "auto"}
              onValueChange={(v) => set({ priority: v === "auto" ? null : (v as BacklogPriority) })}
            >
              <SelectTrigger id="bl-priority" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="auto">Automatic ({PRIORITY_LABELS[automatic]})</SelectItem>
                {(["high", "medium", "low"] as const).map((p) => (
                  <SelectItem key={p} value={p}>
                    {PRIORITY_LABELS[p]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bl-count">Number of posts</Label>
            <Input
              id="bl-count"
              type="number"
              min={1}
              max={30}
              value={form.postCount}
              onChange={(e) => set({ postCount: e.target.value })}
              placeholder={form.heavyPromotion ? "Not set yet" : "1"}
            />
          </div>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input
              type="checkbox"
              checked={form.heavyPromotion}
              onChange={(e) => set({ heavyPromotion: e.target.checked })}
            />
            Heavy promotion, the client wants this pushed hard
          </label>
          {!fromPortal && (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="bl-source">Meeting</Label>
                <Input
                  id="bl-source"
                  value={form.sourceTitle}
                  maxLength={200}
                  onChange={(e) => set({ sourceTitle: e.target.value })}
                  placeholder="Where it came up"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="bl-source-date">Meeting date</Label>
                <Input
                  id="bl-source-date"
                  type="date"
                  value={form.sourceDate}
                  onChange={(e) => set({ sourceDate: e.target.value })}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="bl-link">Recording link (optional)</Label>
                <Input
                  id="bl-link"
                  value={form.sourceUrl}
                  onChange={(e) => set({ sourceUrl: e.target.value })}
                  placeholder="https://"
                />
              </div>
            </>
          )}
        </div>
        <DialogFooter className="flex-col-reverse gap-2 sm:flex-row">
          <Button variant="outline" onClick={onClose} className="w-full sm:w-auto">
            Cancel
          </Button>
          <Button
            onClick={save}
            disabled={saving}
            className="bg-tmc-gold text-tmc-dark hover:bg-tmc-gold-dark w-full sm:w-auto"
          >
            {saving ? "Saving…" : item ? "Save" : "Add to backlog"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
