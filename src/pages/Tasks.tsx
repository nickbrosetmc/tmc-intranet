import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  CalendarPlus,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Link2,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { useUser } from "@/lib/useUser";
import { usePollingRefresh } from "@/lib/usePollingRefresh";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Toaster } from "@/components/ui/sonner";
import {
  buildAllItems,
  buildItemsForUser,
  clientAssigneeId,
  clientIdOf,
  clientNameOf,
  groupByClient,
  NO_CLIENT,
  daysUntilDue,
  elapsedMinutes,
  formatDueDate,
  formatMinutes,
  itemKey,
  PRIORITY_LABELS,
  PRIORITY_TONE,
  sortItems,
  tasksApi,
  todayYmd,
  type PostOption,
  type Task,
  type TasksDashboard,
  type TaskPriority,
  type TaskStatus,
  type TaskWithRefs,
  type UserOption,
  type WeekItem,
} from "@/lib/tasks";
import {
  content,
  statusMeta,
  STATUSES,
  workDueDate,
  type ContentPost,
  type PostStatus,
} from "@/lib/content";

const VIEWS = [
  { id: "my-week", label: "My Week", adminOnly: false },
  { id: "mine", label: "My Tasks", adminOnly: false },
  { id: "all", label: "All Tasks", adminOnly: false },
  { id: "by-client", label: "By Client", adminOnly: false },
  { id: "by-person", label: "By Person", adminOnly: true },
] as const;
type View = (typeof VIEWS)[number]["id"];

export function TasksPage() {
  const userState = useUser();
  const isAdmin =
    userState.status === "authenticated" &&
    userState.user.type === "team" &&
    userState.user.role === "admin";
  const [data, setData] = useState<TasksDashboard | null>(null);
  const [view, setView] = useState<View>("my-week");
  const [focusedUserId, setFocusedUserId] = useState<number | null>(null);
  // "all" shows every client; a client id narrows the list-style views.
  const [clientFilter, setClientFilter] = useState<number | "all">("all");
  const [includeCompleted, setIncludeCompleted] = useState(false);
  const [tick, setTick] = useState(0);

  async function refresh() {
    try {
      setData(await tasksApi.dashboard(includeCompleted));
    } catch (e) {
      toast.error(`Failed to load: ${(e as Error).message}`);
    }
  }

  useEffect(() => {
    if (userState.status !== "authenticated" || userState.user.type !== "team")
      return;
    void refresh();
  }, [userState.status, includeCompleted]);

  // Tick once a minute so the "running for 12m" displays stay fresh.
  useEffect(() => {
    if (!data?.tasks.some((t) => t.status === "in_progress" && t.startedAt))
      return;
    const id = setInterval(() => setTick((n) => n + 1), 30_000);
    return () => clearInterval(id);
  }, [data?.tasks]);
  void tick;

  // Live-refresh so teammates' changes (a post moved to Review, a new task)
  // appear without a manual reload.
  usePollingRefresh(refresh, {
    intervalMs: 45_000,
    enabled:
      userState.status === "authenticated" &&
      userState.user.type === "team",
  });

  if (userState.status !== "authenticated" || userState.user.type !== "team") {
    return (
      <div className="w-full max-w-5xl">
        <p className="text-sm text-muted-foreground">
          Sign in as a team member to use the task tracker.
        </p>
      </div>
    );
  }

  if (!data) {
    return <div className="text-muted-foreground text-sm">Loading…</div>;
  }

  return (
    <div className="w-full max-w-5xl space-y-5">
      <header className="border-b border-tmc-gold/40 pb-4 flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-tmc-dark">
            Tasks
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            What's on your plate. Assign work, track time, link to content.
          </p>
          <DigestToggle />
        </div>
        <CreateTaskDialog
          data={data}
          defaultAssigneeId={data.user.id}
          onCreated={refresh}
        />
      </header>

      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex gap-1 border-b w-full sm:w-auto">
          {VIEWS.filter((v) => isAdmin || !v.adminOnly).map((v) => {
            const active = view === v.id;
            return (
              <button
                key={v.id}
                onClick={() => setView(v.id)}
                className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors ${
                  active
                    ? "border-tmc-gold text-tmc-dark"
                    : "border-transparent text-muted-foreground hover:text-tmc-dark"
                }`}
              >
                {v.label}
              </button>
            );
          })}
        </div>
        <label className="inline-flex items-center gap-2 text-xs text-muted-foreground select-none cursor-pointer">
          <input
            type="checkbox"
            checked={includeCompleted}
            onChange={(e) => setIncludeCompleted(e.target.checked)}
          />
          Show completed
        </label>
      </div>

      {view === "my-week" && (
        <MyWeekView
          data={data}
          myUserId={data.user.id}
          onChanged={refresh}
          clientFilter={clientFilter}
          onClientFilter={setClientFilter}
        />
      )}
      {view === "mine" && (
        <>
          <ClientFilter data={data} value={clientFilter} onChange={setClientFilter} />
          <TaskList
            items={filterByClient(buildItemsForUser(data, data.user.id), data, clientFilter)}
            data={data}
            onChanged={refresh}
          />
        </>
      )}
      {view === "all" && (
        <>
          <ClientFilter data={data} value={clientFilter} onChange={setClientFilter} />
          <TaskList
            items={filterByClient(buildAllItems(data), data, clientFilter)}
            data={data}
            onChanged={refresh}
          />
        </>
      )}
      {view === "by-client" && (
        <ByClientView data={data} onChanged={refresh} />
      )}
      {view === "by-person" && isAdmin && (
        <ByPersonView
          data={data}
          focusedUserId={focusedUserId ?? data.user.id}
          onPickUser={setFocusedUserId}
          onChanged={refresh}
          clientFilter={clientFilter}
          onClientFilter={setClientFilter}
        />
      )}

      <Toaster />
    </div>
  );
}

// ─── By Client ───────────────────────────────────────────────────────────

function filterByClient(
  items: WeekItem[],
  data: TasksDashboard,
  clientId: number | "all",
): WeekItem[] {
  if (clientId === "all") return items;
  return items.filter((it) => clientIdOf(it, data) === clientId);
}

/** Narrows a flat list to one client. Only lists clients that have work. */
function ClientFilter({
  data,
  value,
  onChange,
}: {
  data: TasksDashboard;
  value: number | "all";
  onChange: (v: number | "all") => void;
}) {
  const present = useMemo(() => {
    const ids = new Set(buildAllItems(data).map((it) => clientIdOf(it, data)));
    const list = data.clientOptions
      .filter((c) => ids.has(c.id))
      .map((c) => ({ id: c.id as number, name: c.name }))
      .sort((a, b) => a.name.localeCompare(b.name));
    if (ids.has(NO_CLIENT)) {
      list.push({ id: NO_CLIENT, name: clientNameOf(NO_CLIENT, data) });
    }
    return list;
  }, [data]);

  if (present.length === 0) return null;

  return (
    <div className="flex items-center gap-3 flex-wrap">
      <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground shrink-0">
        Client
      </Label>
      <div className="min-w-[220px]">
        <Select
          value={value === "all" ? "all" : String(value)}
          onValueChange={(v) => onChange(v === "all" ? "all" : Number(v))}
        >
          <SelectTrigger className="h-8 text-sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All clients</SelectItem>
            {present.map((c) => (
              <SelectItem key={c.id} value={String(c.id)}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}

/**
 * The signed-in person's own switch for the daily digest: a 9am weekday
 * email of their open work (see functions/lib/digest.ts).
 */
function DigestToggle() {
  const [on, setOn] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch("/api/preferences")
      .then((r) => (r.ok ? (r.json() as Promise<{ dailyDigest: boolean }>) : null))
      .then((p) => p && setOn(p.dailyDigest))
      .catch(() => {});
  }, []);

  async function change(next: boolean) {
    setSaving(true);
    try {
      const r = await fetch("/api/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dailyDigest: next }),
      });
      if (!r.ok) throw new Error(`${r.status}`);
      setOn(next);
      toast.success(next ? "You'll get your tasks by email at 9am on weekdays" : "Daily digest off");
    } catch (e) {
      toast.error(`Couldn't save: ${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  }

  if (on == null) return null;
  return (
    <label className="mt-2 inline-flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
      <input
        type="checkbox"
        checked={on}
        disabled={saving}
        onChange={(e) => void change(e.target.checked)}
      />
      Email me my open tasks at 9am on weekdays
    </label>
  );
}

/**
 * Everything open, split into one section per client, so a whole client's
 * work can be batched in one sitting. Clients are alphabetical, so a section
 * stays put while its work is completed.
 */
function ByClientView({
  data,
  onChanged,
}: {
  data: TasksDashboard;
  onChanged: () => void;
}) {
  const groups = useMemo(() => groupByClient(buildAllItems(data), data), [data]);
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());

  const toggle = (id: number) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  if (groups.length === 0) {
    return (
      <div className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground">
        Nothing here yet.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {groups.map((g) => {
        const isOpen = !collapsed.has(g.clientId);
        return (
          <section key={g.clientId} className="space-y-2">
            <button
              type="button"
              onClick={() => toggle(g.clientId)}
              className="w-full flex items-center justify-between gap-3 text-left"
            >
              <span className="flex items-center gap-2 min-w-0">
                {isOpen ? (
                  <ChevronDown size={14} className="shrink-0 text-muted-foreground" />
                ) : (
                  <ChevronRight size={14} className="shrink-0 text-muted-foreground" />
                )}
                <span
                  className={`font-semibold truncate ${
                    g.clientId === NO_CLIENT ? "text-muted-foreground" : "text-tmc-dark"
                  }`}
                >
                  {g.clientName}
                </span>
              </span>
              <span className="text-xs text-muted-foreground shrink-0 tabular-nums">
                {g.overdue > 0 && (
                  <span className="text-red-700 font-medium">{g.overdue} late · </span>
                )}
                {g.open} open · {formatMinutes(g.estimatedMinutes)}
              </span>
            </button>
            {isOpen && (
              <TaskList items={g.items} data={data} onChanged={onChanged} />
            )}
          </section>
        );
      })}
    </div>
  );
}

// ─── By Person view (admin) ──────────────────────────────────────────────

function ByPersonView({
  data,
  focusedUserId,
  onPickUser,
  onChanged,
  clientFilter,
  onClientFilter,
}: {
  data: TasksDashboard;
  focusedUserId: number;
  onPickUser: (id: number) => void;
  onChanged: () => void;
  clientFilter: number | "all";
  onClientFilter: (v: number | "all") => void;
}) {
  const focused =
    data.userOptions.find((u) => u.id === focusedUserId) ?? data.userOptions[0];

  return (
    <div className="space-y-4">
      <div className="rounded-lg border bg-card p-3 flex items-center gap-3 flex-wrap">
        <Label htmlFor="by-person-picker" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground shrink-0">
          Viewing
        </Label>
        <div className="min-w-[220px]">
          <Select
            value={String(focusedUserId)}
            onValueChange={(v) => onPickUser(Number(v))}
          >
            <SelectTrigger id="by-person-picker">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {data.userOptions.map((u) => (
                <SelectItem key={u.id} value={String(u.id)}>
                  {u.name ?? u.email}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {focused && (
          <span className="text-xs text-muted-foreground">
            Tasks assigned to {focused.name ?? focused.email}
          </span>
        )}
      </div>

      <MyWeekView
        data={data}
        myUserId={focusedUserId}
        onChanged={onChanged}
        clientFilter={clientFilter}
        onClientFilter={onClientFilter}
      />
    </div>
  );
}

// ─── My Week view ────────────────────────────────────────────────────────

function MyWeekView({
  data,
  myUserId,
  onChanged,
  clientFilter = "all",
  onClientFilter,
}: {
  data: TasksDashboard;
  myUserId: number;
  onChanged: () => void;
  clientFilter?: number | "all";
  onClientFilter?: (v: number | "all") => void;
}) {
  const mine = useMemo(
    () => filterByClient(buildItemsForUser(data, myUserId), data, clientFilter),
    [data, myUserId, clientFilter],
  );

  // Bucket: overdue, today, this week (next 7d), later, no date, completed.
  const buckets = useMemo(() => {
    const overdue: WeekItem[] = [];
    const today: WeekItem[] = [];
    const thisWeek: WeekItem[] = [];
    const later: WeekItem[] = [];
    const noDate: WeekItem[] = [];
    const done: WeekItem[] = [];
    for (const it of mine) {
      if (it.kind === "task" && it.done) {
        done.push(it);
        continue;
      }
      const diff = daysUntilDue(it.dueDate);
      if (diff == null) noDate.push(it);
      else if (diff < 0) overdue.push(it);
      else if (diff === 0) today.push(it);
      else if (diff <= 7) thisWeek.push(it);
      else later.push(it);
    }
    return { overdue, today, thisWeek, later, noDate, done };
  }, [mine]);

  const empty =
    buckets.overdue.length === 0 &&
    buckets.today.length === 0 &&
    buckets.thisWeek.length === 0 &&
    buckets.later.length === 0 &&
    buckets.noDate.length === 0 &&
    buckets.done.length === 0;

  const filter = onClientFilter ? (
    <ClientFilter data={data} value={clientFilter} onChange={onClientFilter} />
  ) : null;

  if (empty) {
    return (
      <div className="space-y-4">
        {filter}
        <div className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground">
          {clientFilter === "all"
            ? 'Nothing on your list. Hit "New task" to start.'
            : "Nothing for that client."}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {filter}
      <SummaryStrip items={mine} data={data} />
      {buckets.overdue.length > 0 && (
        <WeekBucket
          title="Overdue"
          tone="bg-red-50 border-red-200"
          items={buckets.overdue}
          data={data}
          onChanged={onChanged}
        />
      )}
      {buckets.today.length > 0 && (
        <WeekBucket
          title="Today"
          tone="bg-tmc-gold/10 border-tmc-gold/40"
          items={buckets.today}
          data={data}
          onChanged={onChanged}
        />
      )}
      {buckets.thisWeek.length > 0 && (
        <WeekBucket
          title="This week"
          items={buckets.thisWeek}
          data={data}
          onChanged={onChanged}
        />
      )}
      {buckets.later.length > 0 && (
        <WeekBucket
          title="Later"
          items={buckets.later}
          data={data}
          onChanged={onChanged}
        />
      )}
      {buckets.noDate.length > 0 && (
        <WeekBucket
          title="No due date"
          items={buckets.noDate}
          data={data}
          onChanged={onChanged}
        />
      )}
      {buckets.done.length > 0 && (
        <WeekBucket
          title="Done"
          tone="bg-muted border-transparent"
          items={buckets.done}
          data={data}
          onChanged={onChanged}
        />
      )}
    </div>
  );
}

function SummaryStrip({
  items,
  data,
}: {
  items: WeekItem[];
  data: TasksDashboard;
}) {
  const tasksOnly = items.filter((it) => it.kind === "task").map((it) => it.task);
  const postsOnly = items.filter((it) => it.kind === "post").map((it) => it.post);
  const placeholders = items.filter((it) => it.kind === "placeholder");
  const openTasks = tasksOnly.filter(
    (t) => t.status === "pending" || t.status === "in_progress",
  );
  const postFallback = data.defaultPostEstimatedMinutes ?? 0;
  const totalEstimated =
    openTasks.reduce((sum, t) => sum + (t.estimatedMinutes ?? 0), 0) +
    postsOnly.reduce(
      (sum, p) => sum + (p.estimatedMinutes ?? postFallback),
      0,
    ) +
    placeholders.length * postFallback;
  const urgent = openTasks.filter((t) => t.priority === "urgent").length;
  const inProgress = openTasks.filter((t) => t.status === "in_progress").length;
  const openCount = openTasks.length + postsOnly.length + placeholders.length;

  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
      <Stat label="Open" value={openCount} />
      <Stat
        label="In progress"
        value={inProgress}
        tone={inProgress > 0 ? "text-blue-700" : undefined}
      />
      <Stat label="Urgent" value={urgent} tone={urgent > 0 ? "text-red-700" : undefined} />
      <Stat label="Est. time" value={formatMinutes(totalEstimated)} />
    </div>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: number | string;
  tone?: string;
}) {
  return (
    <div className="rounded-lg border bg-card px-3 py-2">
      <div className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">
        {label}
      </div>
      <div className={`text-xl font-semibold tabular-nums ${tone ?? "text-tmc-dark"}`}>
        {value}
      </div>
    </div>
  );
}

function WeekBucket({
  title,
  tone,
  items,
  data,
  onChanged,
}: {
  title: string;
  tone?: string;
  items: WeekItem[];
  data: TasksDashboard;
  onChanged: () => void;
}) {
  // Urgency stays the outer axis so overdue work keeps its place at the top,
  // and each bucket is then split by client so a person can work one client
  // at a time. A bucket that only touches one client stays flat: a lone
  // subheading is noise, not organization.
  const groups = useMemo(() => groupByClient(items, data), [items, data]);
  const split = groups.length > 1;

  return (
    <section className={`rounded-lg border ${tone ?? "bg-card"}`}>
      <div className="px-4 py-2 border-b text-xs font-semibold uppercase tracking-widest text-tmc-slate flex items-center justify-between">
        <span>{title}</span>
        <span className="text-muted-foreground">{items.length}</span>
      </div>
      <ul className="divide-y">
        {split
          ? groups.flatMap((g) => [
              <li
                key={`h-${g.clientId}`}
                className="px-4 py-1.5 bg-muted/60 flex items-baseline justify-between gap-3"
              >
                <span
                  className={`text-[11px] font-semibold uppercase tracking-wider truncate ${
                    g.clientId === NO_CLIENT ? "text-muted-foreground" : "text-tmc-dark"
                  }`}
                >
                  {g.clientName}
                </span>
                <span className="text-[11px] text-muted-foreground shrink-0 tabular-nums">
                  {g.items.length}
                  {/* Completed work has no time left to spend. */}
                  {g.estimatedMinutes > 0 && ` · ${formatMinutes(g.estimatedMinutes)}`}
                </span>
              </li>,
              ...g.items.map((it) => (
                <ItemRow key={itemKey(it)} it={it} data={data} onChanged={onChanged} />
              )),
            ])
          : sortItems(items).map((it) => (
              <ItemRow key={itemKey(it)} it={it} data={data} onChanged={onChanged} />
            ))}
      </ul>
    </section>
  );
}

function ItemRow({
  it,
  data,
  onChanged,
}: {
  it: WeekItem;
  data: TasksDashboard;
  onChanged: () => void;
}) {
  if (it.kind === "task") {
    return <TaskRow task={it.task} data={data} onChanged={onChanged} />;
  }
  if (it.kind === "post") {
    return <PostRow post={it.post} data={data} onChanged={onChanged} />;
  }
  return <PlaceholderRow item={it} data={data} onChanged={onChanged} />;
}

// ─── Generic list (Mine / All views) ─────────────────────────────────────

function TaskList({
  items,
  data,
  onChanged,
}: {
  items: WeekItem[];
  data: TasksDashboard;
  onChanged: () => void;
}) {
  if (items.length === 0) {
    return (
      <div className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground">
        Nothing here yet.
      </div>
    );
  }
  return (
    <section className="rounded-lg border bg-card">
      <ul className="divide-y">
        {sortItems(items).map((it) => (
          <ItemRow key={itemKey(it)} it={it} data={data} onChanged={onChanged} />
        ))}
      </ul>
    </section>
  );
}

// ─── Task row ────────────────────────────────────────────────────────────

function TaskRow({
  task,
  data,
  onChanged,
}: {
  task: TaskWithRefs;
  data: TasksDashboard;
  onChanged: () => void;
}) {
  const isOpen = task.status === "pending" || task.status === "in_progress";
  const isRunning = task.status === "in_progress" && !!task.startedAt;
  const overdue =
    isOpen &&
    task.dueDate &&
    (daysUntilDue(task.dueDate) ?? 0) < 0;

  return (
    <li className="px-4 py-3 flex items-start gap-3">
      <StatusToggle task={task} onChanged={onChanged} />
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2 flex-wrap">
          <span
            className={`text-sm font-medium ${
              task.status === "completed"
                ? "text-muted-foreground line-through"
                : "text-tmc-dark"
            }`}
          >
            {task.title}
          </span>
          <PriorityPill priority={task.priority} />
          {isRunning && (
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-blue-700 bg-blue-100 px-1.5 py-0.5 rounded">
              <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse" />
              Running · {formatMinutes(elapsedMinutes(task.startedAt!))}
            </span>
          )}
        </div>
        {task.description && (
          <p className="text-xs text-muted-foreground mt-1 whitespace-pre-wrap">
            {task.description}
          </p>
        )}
        <div className="text-xs text-muted-foreground mt-1 flex items-center gap-3 flex-wrap">
          <span
            className={overdue ? "text-red-700 font-medium" : undefined}
            title={task.dueDate ?? ""}
          >
            {formatDueDate(task.dueDate)}
          </span>
          <span>· {task.assigneeName ?? task.assigneeEmail}</span>
          {task.estimatedMinutes != null && (
            <span>· est {formatMinutes(task.estimatedMinutes)}</span>
          )}
          {task.actualMinutes != null && task.status === "completed" && (
            <span>· logged {formatMinutes(task.actualMinutes)}</span>
          )}
          {task.contentPostTitle && (
            <span className="inline-flex items-center gap-1">
              <Link2 size={11} /> {task.contentPostTitle}
            </span>
          )}
        </div>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        {isOpen && !isRunning && <StartButton id={task.id} onChanged={onChanged} />}
        <EditTaskDialog task={task} data={data} onChanged={onChanged} />
        <DeleteTaskButton id={task.id} title={task.title} onChanged={onChanged} />
      </div>
    </li>
  );
}

function StatusToggle({
  task,
  onChanged,
}: {
  task: TaskWithRefs;
  onChanged: () => void;
}) {
  const [completeOpen, setCompleteOpen] = useState(false);

  if (task.status === "completed") {
    async function reopen() {
      try {
        await tasksApi.reopen(task.id);
        toast.success("Reopened.");
        onChanged();
      } catch (e) {
        toast.error(`Reopen failed: ${(e as Error).message}`);
      }
    }
    return (
      <button
        onClick={reopen}
        className="mt-0.5 text-green-600 hover:text-tmc-dark transition-colors"
        title="Reopen"
      >
        <CheckCircle2 size={18} />
      </button>
    );
  }

  // Open task — click to complete (with potential time confirmation).
  return (
    <>
      <button
        onClick={() => setCompleteOpen(true)}
        className="mt-0.5 text-muted-foreground hover:text-green-600 transition-colors"
        title="Mark complete"
      >
        <Circle size={18} />
      </button>
      {completeOpen && (
        <CompleteTaskDialog
          task={task}
          open={completeOpen}
          onOpenChange={setCompleteOpen}
          onChanged={onChanged}
        />
      )}
    </>
  );
}

function PriorityPill({ priority }: { priority: TaskPriority }) {
  return (
    <span
      className={`text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded border ${PRIORITY_TONE[priority]}`}
    >
      {PRIORITY_LABELS[priority]}
    </span>
  );
}

// ─── Post row (open content posts surfaced as tasks) ─────────────────────

function PostRow({
  post,
  data,
  onChanged,
}: {
  post: ContentPost;
  data: TasksDashboard;
  onChanged: () => void;
}) {
  const client = data.clientOptions.find((c) => c.id === post.clientId);
  const assignee = data.userOptions.find((u) => u.id === post.assignedTo);
  const reviewer = data.userOptions.find((u) => u.id === post.reviewerId);
  const workDue = workDueDate(post.scheduledDate);
  const overdue = (daysUntilDue(workDue) ?? 0) < 0;
  const [editOpen, setEditOpen] = useState(false);
  const [sendBackOpen, setSendBackOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const editRequester = data.userOptions.find((u) => u.id === post.editRequestedBy);

  // Change status inline. Completing requires pillar + funnel; if they're
  // missing we pop the editor instead of failing.
  async function setStatus(next: PostStatus) {
    if (next === post.status) return;
    if (next === "completed" && (!post.pillarId || !post.funnelStageId)) {
      toast.info("Set a pillar and funnel stage to mark complete.");
      setEditOpen(true);
      return;
    }
    if (next === "review" && !post.reviewerId) {
      toast.info("Pick a reviewer to move this to Review.");
      setEditOpen(true);
      return;
    }
    setSaving(true);
    try {
      // Completing resolves any outstanding change requests.
      const patch: Partial<ContentPost> =
        next === "completed"
          ? { status: next, editNotes: null, editRequestedBy: null, editRequestedAt: null }
          : { status: next };
      await content.updatePost(post.id, patch);
      toast.success(`Moved to ${statusMeta(next).label}`);
      onChanged();
    } catch (e) {
      toast.error(`Update failed: ${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <li className="px-4 py-3 flex flex-wrap sm:flex-nowrap items-start gap-x-3 gap-y-2">
      <Link2
        size={18}
        className="mt-0.5 shrink-0 text-tmc-gold-dark"
        aria-label="Content post"
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2 flex-wrap">
          <span className="text-sm font-medium text-tmc-dark">{post.title}</span>
        </div>
        <div className="text-xs text-muted-foreground mt-1 flex items-center gap-3 flex-wrap">
          <span
            className={overdue ? "text-red-700 font-medium" : undefined}
            title={`Work due ${workDue}; publishes ${post.scheduledDate}`}
          >
            Due {formatDueDate(workDue)}
          </span>
          <span title={`Publishes ${post.scheduledDate}`}>
            · publishes {formatDueDate(post.scheduledDate)}
          </span>
          {client && <span>· {client.name}</span>}
          {post.platform && <span>· {post.platform}</span>}
          {(post.estimatedMinutes ?? data.defaultPostEstimatedMinutes) != null && (
            <span>
              · est{" "}
              {formatMinutes(
                post.estimatedMinutes ?? data.defaultPostEstimatedMinutes,
              )}
            </span>
          )}
          {post.status === "review" && reviewer ? (
            <span>
              · reviewer{" "}
              <span className="font-medium">
                {reviewer.name ?? reviewer.email}
              </span>
            </span>
          ) : assignee ? (
            <span>· {assignee.name ?? assignee.email}</span>
          ) : null}
        </div>
        {post.editNotes && (
          <div className="mt-2 rounded-md border-l-2 border-amber-400 bg-amber-50 px-3 py-2">
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-amber-800">
              <RotateCcw size={11} /> Edits requested
              {editRequester && (
                <span className="font-normal normal-case tracking-normal">
                  by {editRequester.name ?? editRequester.email}
                </span>
              )}
            </div>
            <p className="text-xs text-tmc-dark mt-1 whitespace-pre-wrap">
              {post.editNotes}
            </p>
          </div>
        )}
      </div>
      {/* On a phone the controls drop to their own line under the post
          (indented past the icon), so the title and details get the full
          width instead of a narrow column beside them. */}
      <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto pl-[30px] sm:pl-0 sm:self-center">
        <Select
          value={post.status}
          onValueChange={(v) => setStatus(v as PostStatus)}
        >
          <SelectTrigger
            className="h-8 w-32 text-xs"
            disabled={saving}
            style={{ color: statusMeta(post.status).color }}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUSES.map((st) => (
              <SelectItem key={st.id} value={st.id}>
                {st.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {post.status === "review" && (
          <Button
            size="sm"
            variant="outline"
            className="h-8 px-2 text-xs gap-1 text-amber-800 border-amber-300 hover:bg-amber-50"
            onClick={() => setSendBackOpen(true)}
            title="Send back for edits"
          >
            <RotateCcw size={13} /> Send back
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          className="h-8 px-2 text-muted-foreground hover:text-tmc-dark"
          onClick={() => setEditOpen(true)}
          title="Edit details"
        >
          <Pencil size={14} />
        </Button>
      </div>
      {editOpen && (
        <PostEditDialog
          post={post}
          data={data}
          open={editOpen}
          onOpenChange={setEditOpen}
          onSaved={onChanged}
        />
      )}
      {sendBackOpen && (
        <SendBackDialog
          post={post}
          data={data}
          open={sendBackOpen}
          onOpenChange={setSendBackOpen}
          onSaved={onChanged}
        />
      )}
    </li>
  );
}

// Reviewer kickback: return a post to a specific person with edit notes.
function SendBackDialog({
  post,
  data,
  open,
  onOpenChange,
  onSaved,
}: {
  post: ContentPost;
  data: TasksDashboard;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSaved: () => void;
}) {
  // Default back to whoever drafted it.
  const [assignTo, setAssignTo] = useState<number | null>(
    post.assignedTo ?? clientAssigneeId(data, post.clientId),
  );
  const [notes, setNotes] = useState(post.editNotes ?? "");
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (assignTo == null) {
      toast.error("Pick who should make the edits.");
      return;
    }
    if (!notes.trim()) {
      toast.error("Add a note so they know what to change.");
      return;
    }
    setBusy(true);
    try {
      await content.updatePost(post.id, {
        status: "drafting",
        assignedTo: assignTo,
        editNotes: notes.trim(),
        editRequestedBy: data.user.id,
        editRequestedAt: new Date().toISOString(),
      });
      const who = data.userOptions.find((u) => u.id === assignTo);
      toast.success(`Sent back to ${who?.name ?? "them"} for edits`);
      onOpenChange(false);
      onSaved();
    } catch (e) {
      toast.error(`Send back failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Send back for edits</DialogTitle>
          <DialogDescription>
            Moves "{post.title}" back to Drafting on their task list with your
            notes attached.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label>Assign edits to *</Label>
            <Select
              value={assignTo == null ? "" : String(assignTo)}
              onValueChange={(v) => setAssignTo(Number(v))}
            >
              <SelectTrigger>
                <SelectValue placeholder="Pick a person" />
              </SelectTrigger>
              <SelectContent>
                {data.userOptions.map((u) => (
                  <SelectItem key={u.id} value={String(u.id)}>
                    {u.name ?? u.email}
                    {u.id === post.assignedTo ? " (drafted it)" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>Edit notes *</Label>
            <textarea
              className="w-full min-h-[110px] rounded-md border border-input bg-background px-3 py-2 text-sm"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="What needs to change? e.g. Tighten the hook, swap the second image, fix the CTA link."
              autoFocus
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy}>
            {busy ? "Sending…" : "Send back"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Edit a content post's status + details inline from the Tasks page, so
// e.g. a reviewer can approve (mark complete) or adjust without leaving.
function PostEditDialog({
  post,
  data,
  open,
  onOpenChange,
  onSaved,
}: {
  post: ContentPost;
  data: TasksDashboard;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState(post.title);
  const [status, setStatus] = useState<PostStatus>(post.status);
  const [pillarId, setPillarId] = useState<number | null>(post.pillarId);
  const [funnelStageId, setFunnelStageId] = useState<number | null>(
    post.funnelStageId,
  );
  const [platform, setPlatform] = useState(post.platform ?? "");
  const [assignedTo, setAssignedTo] = useState<number | null>(post.assignedTo);
  const [reviewerId, setReviewerId] = useState<number | null>(post.reviewerId);
  const [notes, setNotes] = useState(post.notes ?? "");
  const [saving, setSaving] = useState(false);

  const needsTags = status === "completed";
  const missingTags = needsTags && (pillarId == null || funnelStageId == null);
  const missingReviewer = status === "review" && reviewerId == null;

  async function save() {
    if (!title.trim()) {
      toast.error("Title is required.");
      return;
    }
    if (missingTags) {
      toast.error("Pillar and funnel stage are required to mark complete.");
      return;
    }
    if (missingReviewer) {
      toast.error("Pick a reviewer to move this to Review.");
      return;
    }
    setSaving(true);
    try {
      await content.updatePost(post.id, {
        title: title.trim(),
        status,
        pillarId,
        funnelStageId,
        platform: platform.trim() || null,
        assignedTo,
        reviewerId,
        notes: notes.trim() || null,
      });
      toast.success("Post updated");
      onOpenChange(false);
      onSaved();
    } catch (e) {
      toast.error(`Save failed: ${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  }

  const userSelect = (
    value: number | null,
    onChange: (v: number | null) => void,
    placeholder: string,
  ) => (
    <Select
      value={value == null ? "__none__" : String(value)}
      onValueChange={(v) => onChange(v === "__none__" ? null : Number(v))}
    >
      <SelectTrigger>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="__none__">{placeholder}</SelectItem>
        {data.userOptions.map((u) => (
          <SelectItem key={u.id} value={String(u.id)}>
            {u.name ?? u.email}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit content post</DialogTitle>
          <DialogDescription>
            Update status and details without leaving your task list.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label>Title</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>Status</Label>
              <Select
                value={status}
                onValueChange={(v) => setStatus(v as PostStatus)}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {STATUSES.map((st) => (
                    <SelectItem key={st.id} value={st.id}>
                      {st.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Platform</Label>
              <Input
                value={platform}
                onChange={(e) => setPlatform(e.target.value)}
                placeholder="Instagram, LinkedIn…"
              />
            </div>
            <div className="space-y-1">
              <Label>
                Pillar {needsTags && <span className="text-red-600">*</span>}
              </Label>
              <Select
                value={pillarId == null ? "__none__" : String(pillarId)}
                onValueChange={(v) =>
                  setPillarId(v === "__none__" ? null : Number(v))
                }
              >
                <SelectTrigger className={missingTags && pillarId == null ? "border-red-400" : ""}>
                  <SelectValue placeholder="None" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">None</SelectItem>
                  {data.pillars.map((p) => (
                    <SelectItem key={p.id} value={String(p.id)}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>
                Funnel stage {needsTags && <span className="text-red-600">*</span>}
              </Label>
              <Select
                value={funnelStageId == null ? "__none__" : String(funnelStageId)}
                onValueChange={(v) =>
                  setFunnelStageId(v === "__none__" ? null : Number(v))
                }
              >
                <SelectTrigger className={missingTags && funnelStageId == null ? "border-red-400" : ""}>
                  <SelectValue placeholder="None" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">None</SelectItem>
                  {data.funnelStages.map((f) => (
                    <SelectItem key={f.id} value={String(f.id)}>
                      {f.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Assigned to</Label>
              {userSelect(assignedTo, setAssignedTo, "Unassigned")}
            </div>
            <div className="space-y-1">
              <Label>
                Reviewer{" "}
                {status === "review" && <span className="text-red-600">*</span>}
              </Label>
              {userSelect(reviewerId, setReviewerId, "None")}
            </div>
          </div>
          <div className="space-y-1">
            <Label>Notes</Label>
            <textarea
              className="w-full min-h-[60px] rounded-md border border-input bg-background px-3 py-2 text-sm"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={save} disabled={saving}>
            {saving ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Placeholder row (virtual weekly post slots) ─────────────────────────

function PlaceholderRow({
  item,
  data,
  onChanged,
}: {
  item: Extract<WeekItem, { kind: "placeholder" }>;
  data: TasksDashboard;
  onChanged: () => void;
}) {
  const overdue = (daysUntilDue(item.dueDate) ?? 0) < 0;
  return (
    <li className="px-4 py-3 flex items-start gap-3">
      <CalendarPlus
        size={18}
        className="mt-0.5 shrink-0 text-tmc-slate"
        aria-label="Weekly post placeholder"
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2 flex-wrap">
          <span className="text-sm font-medium text-tmc-dark">
            {item.clientName} post
          </span>
          <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded border border-dashed border-tmc-slate/40 text-tmc-slate">
            Slot {item.slotIndex}/{item.slotsTotal}
          </span>
        </div>
        <div className="text-xs text-muted-foreground mt-1 flex items-center gap-3 flex-wrap">
          <span className={overdue ? "text-red-700 font-medium" : undefined}>
            Due {formatDueDate(item.dueDate)}
          </span>
          <span>· Not yet scheduled</span>
        </div>
      </div>
      <NewPostFromPlaceholderDialog
        item={item}
        data={data}
        onCreated={onChanged}
      />
    </li>
  );
}

function NewPostFromPlaceholderDialog({
  item,
  data,
  onCreated,
}: {
  item: Extract<WeekItem, { kind: "placeholder" }>;
  data: TasksDashboard;
  onCreated: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [scheduledDate, setScheduledDate] = useState(item.dueDate);
  const [platform, setPlatform] = useState("");
  const [busy, setBusy] = useState(false);

  function reset() {
    setTitle("");
    setScheduledDate(item.dueDate);
    setPlatform("");
  }

  async function submit() {
    if (!title.trim()) {
      toast.error("Title required.");
      return;
    }
    setBusy(true);
    try {
      await content.createPost({
        clientId: item.clientId,
        title: title.trim(),
        scheduledDate,
        platform: platform.trim() || null,
        status: "idea",
        assignedTo: clientAssigneeId(data, item.clientId),
        estimatedMinutes: data.defaultPostEstimatedMinutes ?? null,
      });
      toast.success("Post added to the planner.");
      setOpen(false);
      reset();
      onCreated();
    } catch (e) {
      toast.error(`Save failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button
          size="sm"
          className="gap-1 bg-tmc-gold text-tmc-dark hover:bg-tmc-gold-dark"
        >
          <Plus size={14} /> Add post
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New post for {item.clientName}</DialogTitle>
          <DialogDescription>
            Lands on the content planner as an Idea — refine pillar /
            funnel / status there.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="ph-title">Title *</Label>
            <Input
              id="ph-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              autoFocus
              placeholder="What's the post about?"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="ph-date">Scheduled date</Label>
              <Input
                id="ph-date"
                type="date"
                min={data.weekStart}
                max={data.weekEnd}
                value={scheduledDate}
                onChange={(e) => setScheduledDate(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ph-platform">Platform</Label>
              <Input
                id="ph-platform"
                value={platform}
                onChange={(e) => setPlatform(e.target.value)}
                placeholder="Instagram, LinkedIn…"
              />
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy}>
            {busy ? "Adding…" : "Add to planner"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Buttons ─────────────────────────────────────────────────────────────

function StartButton({
  id,
  onChanged,
}: {
  id: number;
  onChanged: () => void;
}) {
  async function start() {
    try {
      await tasksApi.start(id);
      toast.success("Timer started.");
      onChanged();
    } catch (e) {
      toast.error(`Start failed: ${(e as Error).message}`);
    }
  }
  return (
    <Button
      size="sm"
      variant="ghost"
      onClick={start}
      className="h-8 px-2 text-blue-700 hover:bg-blue-100"
      title="Start timer"
    >
      <Play size={14} />
    </Button>
  );
}

function DeleteTaskButton({
  id,
  title,
  onChanged,
}: {
  id: number;
  title: string;
  onChanged: () => void;
}) {
  async function remove() {
    try {
      await tasksApi.remove(id);
      toast.success("Deleted.");
      onChanged();
    } catch (e) {
      toast.error(`Delete failed: ${(e as Error).message}`);
    }
  }
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          size="sm"
          variant="ghost"
          className="h-8 px-2 text-muted-foreground hover:text-destructive"
          title="Delete task"
        >
          <Trash2 size={14} />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete "{title}"?</AlertDialogTitle>
          <AlertDialogDescription>
            This can't be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={remove}>Delete</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

// ─── Complete dialog (editable elapsed) ──────────────────────────────────

function CompleteTaskDialog({
  task,
  open,
  onOpenChange,
  onChanged,
}: {
  task: TaskWithRefs;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onChanged: () => void;
}) {
  const auto = task.startedAt ? elapsedMinutes(task.startedAt) : null;
  const [minutes, setMinutes] = useState<string>(
    auto != null ? String(auto) : task.actualMinutes != null ? String(task.actualMinutes) : "",
  );
  const [busy, setBusy] = useState(false);

  async function complete() {
    setBusy(true);
    try {
      const n = minutes.trim() === "" ? null : Number(minutes);
      if (n != null && (!Number.isFinite(n) || n < 0)) {
        toast.error("Minutes must be a non-negative number.");
        setBusy(false);
        return;
      }
      await tasksApi.complete(task.id, n);
      toast.success("Marked complete.");
      onOpenChange(false);
      onChanged();
    } catch (e) {
      toast.error(`Complete failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Mark complete</DialogTitle>
          <DialogDescription>
            {auto != null
              ? `Timer ran for ${formatMinutes(auto)}. Adjust if needed.`
              : "Optionally log how long this took."}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1">
          <Label htmlFor="complete-minutes">Minutes worked</Label>
          <Input
            id="complete-minutes"
            type="number"
            min={0}
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
            placeholder="Leave blank to skip"
          />
        </div>
        <DialogFooter>
          <Button
            variant="ghost"
            onClick={() => onOpenChange(false)}
            disabled={busy}
          >
            Cancel
          </Button>
          <Button onClick={complete} disabled={busy}>
            {busy ? "Saving…" : "Complete"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Create dialog ───────────────────────────────────────────────────────

function CreateTaskDialog({
  data,
  defaultAssigneeId,
  onCreated,
}: {
  data: TasksDashboard;
  defaultAssigneeId: number;
  onCreated: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
      }}
    >
      <DialogTrigger asChild>
        <Button className="gap-2">
          <Plus size={16} /> New task
        </Button>
      </DialogTrigger>
      {open && (
        <TaskForm
          mode="create"
          data={data}
          defaultAssigneeId={defaultAssigneeId}
          onSaved={() => {
            setOpen(false);
            onCreated();
          }}
          onCancel={() => setOpen(false)}
        />
      )}
    </Dialog>
  );
}

function EditTaskDialog({
  task,
  data,
  onChanged,
}: {
  task: TaskWithRefs;
  data: TasksDashboard;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          size="sm"
          variant="ghost"
          className="h-8 px-2 text-muted-foreground hover:text-tmc-dark"
          title="Edit task"
        >
          <Pencil size={14} />
        </Button>
      </DialogTrigger>
      {open && (
        <TaskForm
          mode="edit"
          task={task}
          data={data}
          defaultAssigneeId={task.assigneeId}
          onSaved={() => {
            setOpen(false);
            onChanged();
          }}
          onCancel={() => setOpen(false)}
        />
      )}
    </Dialog>
  );
}

function TaskForm({
  mode,
  task,
  data,
  defaultAssigneeId,
  onSaved,
  onCancel,
}: {
  mode: "create" | "edit";
  task?: TaskWithRefs;
  data: TasksDashboard;
  defaultAssigneeId: number;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(task?.title ?? "");
  const [description, setDescription] = useState(task?.description ?? "");
  const [assigneeId, setAssigneeId] = useState<number>(
    task?.assigneeId ?? defaultAssigneeId,
  );
  const [priority, setPriority] = useState<TaskPriority>(
    task?.priority ?? "medium",
  );
  const [dueDate, setDueDate] = useState(task?.dueDate ?? "");
  const [estMinutes, setEstMinutes] = useState(
    task?.estimatedMinutes != null ? String(task.estimatedMinutes) : "",
  );
  const [contentPostId, setContentPostId] = useState<number | null>(
    task?.contentPostId ?? null,
  );
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!title.trim()) {
      toast.error("Title is required.");
      return;
    }
    setBusy(true);
    try {
      const est = estMinutes.trim() === "" ? null : Number(estMinutes);
      if (est != null && (!Number.isFinite(est) || est < 0)) {
        toast.error("Estimated minutes must be non-negative.");
        setBusy(false);
        return;
      }
      const payload = {
        title: title.trim(),
        description: description.trim() || undefined,
        assigneeId,
        priority,
        dueDate: dueDate || null,
        estimatedMinutes: est,
        contentPostId: contentPostId ?? null,
      };
      if (mode === "create") {
        await tasksApi.create(payload);
        toast.success("Task created.");
      } else if (task) {
        await tasksApi.update(task.id, payload);
        toast.success("Task updated.");
      }
      onSaved();
    } catch (e) {
      toast.error(`Save failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <DialogContent className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>
          {mode === "create" ? "New task" : "Edit task"}
        </DialogTitle>
        <DialogDescription>
          Assign it, set a priority, give it a deadline if you've got one.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <div className="space-y-1">
          <Label htmlFor="task-title">Title *</Label>
          <Input
            id="task-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="What needs doing?"
            autoFocus
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="task-desc">Description</Label>
          <textarea
            id="task-desc"
            className="w-full min-h-[60px] rounded-md border border-input bg-background px-3 py-2 text-sm"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional details"
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label>Assignee</Label>
            <AssigneeSelect
              users={data.userOptions}
              value={assigneeId}
              onChange={setAssigneeId}
            />
          </div>
          <div className="space-y-1">
            <Label>Priority</Label>
            <PrioritySelect value={priority} onChange={setPriority} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="task-due">Due date</Label>
            <Input
              id="task-due"
              type="date"
              min={todayYmd()}
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="task-est">Estimated minutes</Label>
            <Input
              id="task-est"
              type="number"
              min={0}
              value={estMinutes}
              onChange={(e) => setEstMinutes(e.target.value)}
              placeholder="30"
            />
          </div>
        </div>
        <div className="space-y-1">
          <Label>Linked content post</Label>
          <ContentPostSelect
            posts={data.postOptions}
            value={contentPostId}
            onChange={setContentPostId}
          />
        </div>
      </div>
      <DialogFooter>
        <Button variant="ghost" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button onClick={save} disabled={busy}>
          {busy ? "Saving…" : mode === "create" ? "Create task" : "Save"}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

function AssigneeSelect({
  users,
  value,
  onChange,
}: {
  users: UserOption[];
  value: number;
  onChange: (id: number) => void;
}) {
  return (
    <Select value={String(value)} onValueChange={(v) => onChange(Number(v))}>
      <SelectTrigger>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {users.map((u) => (
          <SelectItem key={u.id} value={String(u.id)}>
            {u.name ?? u.email}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function PrioritySelect({
  value,
  onChange,
}: {
  value: TaskPriority;
  onChange: (p: TaskPriority) => void;
}) {
  return (
    <Select
      value={value}
      onValueChange={(v) => onChange(v as TaskPriority)}
    >
      <SelectTrigger>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {(["urgent", "high", "medium", "low"] as TaskPriority[]).map((p) => (
          <SelectItem key={p} value={p}>
            {PRIORITY_LABELS[p]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function ContentPostSelect({
  posts,
  value,
  onChange,
}: {
  posts: PostOption[];
  value: number | null;
  onChange: (id: number | null) => void;
}) {
  return (
    <Select
      value={value == null ? "__none__" : String(value)}
      onValueChange={(v) => onChange(v === "__none__" ? null : Number(v))}
    >
      <SelectTrigger>
        <SelectValue placeholder="None" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="__none__">None</SelectItem>
        {posts.map((p) => (
          <SelectItem key={p.id} value={String(p.id)}>
            {p.scheduledDate} · {p.title}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export type { TaskStatus, Task };
