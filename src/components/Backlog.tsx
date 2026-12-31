// The Backlog and Review tabs on the Content page.

import { useState } from "react";
import { MoreHorizontal, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { BacklogItemDialog } from "@/components/BacklogItemDialog";
import { SuggestionDialog } from "@/components/SuggestionDialog";
import { statusMeta, type PostStatus } from "@/lib/content";
import type { BacklogState } from "@/lib/useBacklog";
import {
  addDaysYmd,
  BACKLOG_STATUS_LABELS,
  backlogApi,
  FLAG_LABELS,
  flagsFor,
  isOpenStatus,
  postBy,
  PRIORITY_LABELS,
  priorityOf,
  reviewSections,
  shortDate,
  slotsNeeded,
  sortBacklog,
  suggestSlots,
  type BacklogFlag,
  type BacklogItem,
  type BacklogPayload,
  type BacklogPost,
  type BacklogPriority,
  type UpcomingPost,
} from "@/lib/backlog";

type ViewProps = {
  state: BacklogState;
  /** Reloads the backlog and the calendar. */
  onChanged: () => void;
};

export function BacklogView({ state, onChanged }: ViewProps) {
  const { data, includeClosed, setIncludeClosed } = state;
  const [clientId, setClientId] = useState("all");
  const [adding, setAdding] = useState(false);
  if (!data) return <NotLoaded state={state} />;

  const inUse = new Set(data.items.map((i) => i.clientId));
  const filterClients = data.clients.filter((c) => inUse.has(c.id) || String(c.id) === clientId);
  const items = sortBacklog(
    data.items.filter((i) => clientId === "all" || String(i.clientId) === clientId),
  );
  const open = items.filter((i) => isOpenStatus(i.status));
  const closed = items.filter((i) => !isOpenStatus(i.status)).reverse();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Select value={clientId} onValueChange={setClientId}>
          <SelectTrigger className="w-full sm:w-56" aria-label="Client">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All clients</SelectItem>
            {filterClients.map((c) => (
              <SelectItem key={c.id} value={String(c.id)}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <input
            type="checkbox"
            checked={includeClosed}
            onChange={(e) => setIncludeClosed(e.target.checked)}
          />
          Show done and dropped
        </label>
        <Button
          size="sm"
          className="ml-auto bg-tmc-gold text-tmc-dark hover:bg-tmc-gold-dark"
          onClick={() => setAdding(true)}
        >
          Add request
        </Button>
      </div>

      <ScanStatus data={data} />

      <Section title="Open" count={open.length}>
        {open.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nothing waiting. Add what clients ask for here and it stays until it's posted.
          </p>
        ) : (
          <ItemList items={open} data={data} onChanged={onChanged} />
        )}
      </Section>
      {includeClosed && closed.length > 0 && (
        <Section title="Done and dropped" count={closed.length}>
          <ItemList items={closed} data={data} onChanged={onChanged} />
        </Section>
      )}

      {adding && (
        <BacklogItemDialog
          clients={data.clients}
          onClose={() => setAdding(false)}
          onSaved={onChanged}
        />
      )}
    </div>
  );
}

export function ReviewView({ state, onChanged }: ViewProps) {
  const { data } = state;
  if (!data) return <NotLoaded state={state} />;
  const sections = reviewSections(data.items, data.today, data.alertDays);
  if (sections.length === 0) {
    return (
      <div className="space-y-4">
        <ScanStatus data={data} />
        <Card>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              Nothing to review. Items show up here when they're new, missing something, or getting
              close to their post by date.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <ScanStatus data={data} />
      {sections.map((s) => (
        <Section key={s.id} title={s.label} count={s.items.length}>
          <ItemList items={s.items} data={data} onChanged={onChanged} />
        </Section>
      ))}
    </div>
  );
}

/** Days without a finished scan before it's called out. A weekend is fine. */
const SCAN_STALE_DAYS = 3;

/** When client meetings were last read for requests. Hidden until the first time. */
function ScanStatus({ data }: { data: BacklogPayload }) {
  if (!data.lastScan) return null;
  const when = new Date(data.lastScan).toLocaleString("en-US", {
    timeZone: "America/Chicago",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  if (data.lastScan.slice(0, 10) >= addDaysYmd(data.today, -SCAN_STALE_DAYS)) {
    return <p className="text-xs text-muted-foreground">Client meetings last read {when}</p>;
  }
  return (
    <p className="rounded-md bg-amber-100 px-3 py-2 text-sm text-amber-900">
      Client meetings haven't been read since {when}, so newer requests may be missing. The scan
      only runs while the Claude app is open on the Mac it was set up on.
    </p>
  );
}

function NotLoaded({ state }: { state: BacklogState }) {
  if (!state.error) return <p className="text-sm text-muted-foreground">Loading backlog…</p>;
  return (
    <div className="flex items-center gap-3 text-sm">
      <span className="text-destructive">Couldn't load the backlog: {state.error}</span>
      <Button size="sm" variant="outline" onClick={() => void state.refresh()}>
        Try again
      </Button>
    </div>
  );
}

function Section({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">
          {title} <span className="font-normal text-muted-foreground tabular-nums">{count}</span>
        </CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function ItemList({
  items,
  data,
  onChanged,
}: {
  items: BacklogItem[];
  data: BacklogPayload;
  onChanged: () => void;
}) {
  const swapFor = new Map<number, UpcomingPost>();
  for (const [postId, suggested] of suggestSlots(data)) {
    const post = data.upcoming.find((p) => p.id === postId && p.canSwap);
    if (post) for (const i of suggested) swapFor.set(i.id, post);
  }
  return (
    <ul className="divide-y">
      {items.map((i) => (
        <ItemRow key={i.id} item={i} data={data} suggestedSwap={swapFor.get(i.id)} onChanged={onChanged} />
      ))}
    </ul>
  );
}

const CHIP = "inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide";
const PRIORITY_TONE: Record<BacklogPriority, string> = {
  high: "bg-tmc-dark text-white",
  medium: "bg-tmc-slate/20 text-tmc-dark",
  low: "bg-muted text-muted-foreground",
};
const FLAG_TONE: Record<BacklogFlag, string> = {
  overdue: "bg-red-100 text-red-800",
  due_soon: "bg-amber-100 text-amber-800",
  slot_late: "bg-red-100 text-red-800",
  needs_client: "bg-amber-100 text-amber-800",
  needs_date: "bg-amber-100 text-amber-800",
  needs_count: "bg-amber-100 text-amber-800",
};

function ItemRow({
  item,
  data,
  suggestedSwap,
  onChanged,
}: {
  item: BacklogItem;
  data: BacklogPayload;
  /** The planned post it could take the slot of, when nothing else is open. */
  suggestedSwap?: UpcomingPost;
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState<BacklogPost | null>(null);
  const [swapping, setSwapping] = useState<UpcomingPost | null>(null);
  const [busy, setBusy] = useState(false);

  const open = isOpenStatus(item.status);
  const client = data.clients.find((c) => c.id === item.clientId);
  const priority = priorityOf(item);
  const flags = flagsFor(item, data.today, data.alertDays);
  const by = postBy(item);
  const needed = slotsNeeded(item);
  const blocks = data.emptyBlocks.filter((b) => b.clientId === item.clientId);
  const swappable = data.upcoming.filter(
    (p) => p.canSwap && p.clientId === item.clientId && p.backlogItemId !== item.id,
  );
  const source = [item.sourceTitle, item.sourceDate && shortDate(item.sourceDate)]
    .filter(Boolean)
    .join(", ");

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await action();
      toast.success(done);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
      onChanged();
    }
  }

  return (
    <li className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0 space-y-2">
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium text-tmc-dark">{item.idea}</span>
            {open ? (
              <span className={`${CHIP} ${PRIORITY_TONE[priority]}`}>{PRIORITY_LABELS[priority]}</span>
            ) : (
              <span className={`${CHIP} bg-muted text-muted-foreground`}>
                {BACKLOG_STATUS_LABELS[item.status]}
              </span>
            )}
            {item.heavyPromotion && (
              <span className={`${CHIP} bg-tmc-gold/30 text-tmc-dark`}>Heavy promotion</span>
            )}
            {flags.map((f) => (
              <span key={f} className={`${CHIP} ${FLAG_TONE[f]}`}>
                {FLAG_LABELS[f]}
              </span>
            ))}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {[
              client?.name ?? "No client yet",
              by && `Post by ${shortDate(by)}`,
              item.eventDate && item.eventDate !== by && `Event ${shortDate(item.eventDate)}`,
              (item.postCount ?? 1) > 1 && `${item.posts.length} of ${item.postCount} posts placed`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        {item.request && (
          <p className="max-w-prose whitespace-pre-wrap break-words border-l-2 border-tmc-gold/60 pl-3 text-sm">
            {item.request}
          </p>
        )}
        {(source || item.sourceUrl) && (
          <p className="text-xs text-muted-foreground">
            {source && `From ${source}`}
            {item.sourceUrl && (
              <a
                href={item.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`underline underline-offset-2 hover:text-tmc-dark ${source ? "ml-2" : ""}`}
              >
                Recording
              </a>
            )}
          </p>
        )}
        {suggestedSwap && (
          <button
            type="button"
            className="text-left text-xs font-medium text-tmc-dark underline underline-offset-2 hover:text-tmc-gold-dark"
            onClick={() => setSwapping(suggestedSwap)}
          >
            Suggestion: take {shortDate(suggestedSwap.scheduledDate)} from "{suggestedSwap.title}"
          </button>
        )}
        {item.posts.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {item.posts.map((p) => (
              <span
                key={p.id}
                className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs"
              >
                {shortDate(p.scheduledDate)}, {statusMeta(p.status as PostStatus).label}
                {p.status === "idea" && open && (
                  <button
                    type="button"
                    className="text-muted-foreground hover:text-destructive"
                    aria-label={`Take the ${shortDate(p.scheduledDate)} post off the calendar`}
                    disabled={busy}
                    onClick={() => setRemoving(p)}
                  >
                    <X size={12} />
                  </button>
                )}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {open && item.clientId != null && needed > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="outline" disabled={busy}>
                Place
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              {blocks.length === 0 ? (
                <p className="px-1.5 py-1 text-xs text-muted-foreground">
                  No empty blocks for this client. Each week's blocks open the week before.
                </p>
              ) : (
                blocks.map((b) => (
                  <DropdownMenuItem
                    key={b.id}
                    onSelect={() =>
                      void run(
                        () => backlogApi.place(item.id, b.id),
                        `Placed on ${shortDate(b.scheduledDate)}`,
                      )
                    }
                  >
                    {shortDate(b.scheduledDate)}
                    {by && b.scheduledDate > by && (
                      <span className="ml-auto text-xs text-red-700">After post by</span>
                    )}
                  </DropdownMenuItem>
                ))
              )}
              {swappable.length > 0 && (
                <DropdownMenuLabel>Swap with a planned post</DropdownMenuLabel>
              )}
              {swappable.map((p) => (
                <DropdownMenuItem key={p.id} onSelect={() => setSwapping(p)}>
                  <span className="shrink-0">{shortDate(p.scheduledDate)}</span>
                  <span className="truncate text-xs text-muted-foreground">{p.title}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <Button size="sm" variant="outline" disabled={busy} onClick={() => setEditing(true)}>
          Edit
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="ghost" disabled={busy} aria-label={`More for ${item.idea}`}>
              <MoreHorizontal size={16} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            {open ? (
              <>
                {flags.includes("needs_date") && (
                  <DropdownMenuItem
                    onSelect={() =>
                      void run(() => backlogApi.update(item.id, { noDateNeeded: true }), "Saved")
                    }
                  >
                    No date needed
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem
                  onSelect={() =>
                    void run(() => backlogApi.update(item.id, { status: "done" }), "Marked done")
                  }
                >
                  Mark done
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={() =>
                    void run(() => backlogApi.update(item.id, { status: "dropped" }), "Dropped")
                  }
                >
                  Drop
                </DropdownMenuItem>
              </>
            ) : (
              <DropdownMenuItem
                onSelect={() =>
                  void run(() => backlogApi.update(item.id, { status: "new" }), "Reopened")
                }
              >
                Reopen
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {editing && (
        <BacklogItemDialog
          item={item}
          clients={data.clients}
          onClose={() => setEditing(false)}
          onSaved={onChanged}
        />
      )}
      {swapping && (
        <SuggestionDialog
          post={swapping}
          items={[item]}
          onClose={() => setSwapping(null)}
          onChanged={onChanged}
        />
      )}
      <AlertDialog open={removing != null} onOpenChange={(o) => !o && setRemoving(null)}>
        <AlertDialogContent className="w-[calc(100vw-1rem)] max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>Take this off the calendar?</AlertDialogTitle>
            <AlertDialogDescription>
              The {removing && shortDate(removing.scheduledDate)} block goes back to empty, and any
              changes to its title or notes are lost. The request stays in the backlog.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const post = removing!;
                void run(() => backlogApi.unplace(item.id, post.id), "Back in the backlog");
              }}
            >
              Take it off
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}
