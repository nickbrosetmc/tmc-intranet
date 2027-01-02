import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useUser } from "@/lib/useUser";
import { usePollingRefresh } from "@/lib/usePollingRefresh";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Toaster } from "@/components/ui/sonner";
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
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { finance } from "@/lib/finance";
import {
  addDays,
  computeProgress,
  content,
  coverage,
  parseIsoDate,
  startOfWeek,
  statusMeta,
  STATUSES,
  toIsoDate,
  weekDates,
  weekLabel,
  type ContentClient,
  type ContentDashboard,
  type ContentPost,
  type FunnelStage,
  type Pillar,
  type PostStatus,
} from "@/lib/content";
import { tasksApi, type TaskWithRefs } from "@/lib/tasks";
import { EditInFinance } from "@/components/EditInFinance";
import { BacklogView, ReviewView } from "@/components/Backlog";
import { SuggestionDialog } from "@/components/SuggestionDialog";
import { DEFAULT_ALERT_DAYS, reviewCount, suggestSlots, type BacklogItem } from "@/lib/backlog";
import { useBacklog } from "@/lib/useBacklog";

const ALL_TABS = [
  { id: "week", label: "This Week", adminOnly: false },
  { id: "backlog", label: "Backlog", adminOnly: false },
  { id: "review", label: "Review", adminOnly: false },
  { id: "coverage", label: "Coverage", adminOnly: false },
  { id: "settings", label: "Settings", adminOnly: true },
] as const;
type Tab = (typeof ALL_TABS)[number]["id"];

export function ContentPage() {
  const userState = useUser();
  const isAdmin =
    userState.status === "authenticated" &&
    userState.user.type === "team" &&
    userState.user.role === "admin";
  const TABS = ALL_TABS.filter((t) => !t.adminOnly || isAdmin);

  const [tab, setTab] = useState<Tab>("week");
  // Anchor date — we work in week chunks. Default shows the production week
  // (the week whose completion deadline is THIS Friday).
  const [anchorIso, setAnchorIso] = useState<string>(() => {
    const today = new Date();
    // Show next week by default (the one we're approving FOR)
    return toIsoDate(addDays(startOfWeek(today), 7));
  });

  // /tasks deep-links to a specific post via ?focusPost=N. We re-anchor
  // the week to the post's date once the dashboard arrives and pass the
  // id down so the matching PostChip opens its dialog on mount.
  const [focusPostId, setFocusPostId] = useState<number | null>(() => {
    if (typeof window === "undefined") return null;
    const raw = new URLSearchParams(window.location.search).get("focusPost");
    const n = raw ? Number(raw) : NaN;
    return Number.isFinite(n) && n > 0 ? n : null;
  });

  // Fetch a wide range — 90 days back (for rolling Coverage windows) +
  // 5 weeks around the anchor so This Week is covered even if user is
  // browsing a future week.
  const range = useMemo(() => {
    const today = new Date();
    const anchor = parseIsoDate(anchorIso);
    const earliest = new Date(
      Math.min(
        today.getTime() - 90 * 24 * 60 * 60 * 1000,
        anchor.getTime() - 14 * 24 * 60 * 60 * 1000,
      ),
    );
    const latest = new Date(
      Math.max(
        today.getTime() + 35 * 24 * 60 * 60 * 1000,
        anchor.getTime() + 21 * 24 * 60 * 60 * 1000,
      ),
    );
    return { start: toIsoDate(earliest), end: toIsoDate(latest) };
  }, [anchorIso]);

  const [d, setD] = useState<ContentDashboard | null>(null);
  const [tasksByPost, setTasksByPost] = useState<Map<number, TaskWithRefs[]>>(
    new Map(),
  );

  async function refresh() {
    try {
      const data = await content.dashboard(range.start, range.end);
      setD(data);
      const postIds = data.posts.map((p) => p.id);
      if (postIds.length > 0) {
        const { tasks } = await tasksApi.forPosts(postIds);
        const map = new Map<number, TaskWithRefs[]>();
        for (const t of tasks) {
          if (t.contentPostId == null) continue;
          const list = map.get(t.contentPostId) ?? [];
          list.push(t);
          map.set(t.contentPostId, list);
        }
        setTasksByPost(map);
      } else {
        setTasksByPost(new Map());
      }
    } catch (e) {
      toast.error(`Failed to load content: ${(e as Error).message}`);
    }
  }
  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range.start, range.end]);

  // Once we have data, jump the anchor to the focused post's week.
  useEffect(() => {
    if (!focusPostId || !d) return;
    const p = d.posts.find((p) => p.id === focusPostId);
    if (!p) return;
    setAnchorIso(toIsoDate(startOfWeek(parseIsoDate(p.scheduledDate))));
  }, [focusPostId, d]);

  const backlog = useBacklog();
  const suggestions = useMemo(
    () => (backlog.data ? suggestSlots(backlog.data) : new Map<number, BacklogItem[]>()),
    [backlog.data],
  );
  // Placing a backlog item changes the calendar, and completing a post
  // changes the backlog, so the two reload together.
  function refreshAll() {
    void refresh();
    void backlog.refresh();
  }

  // Live-refresh so the grid reflects teammates' edits without a reload.
  usePollingRefresh(refreshAll, { intervalMs: 45_000 });

  if (!d) {
    return <div className="text-muted-foreground text-sm">Loading content pipeline…</div>;
  }

  return (
    <div className="w-full max-w-6xl space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-tmc-dark">
            Content Pipeline
          </h1>
          <p className="text-sm text-muted-foreground">
            Weekly content production with pillar & funnel coverage tracking.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-1 border-b">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => {
              setTab(t.id);
              // The week's blocks may have opened since the backlog loaded.
              if (t.id === "backlog" || t.id === "review") void backlog.refresh();
            }}
            className={`px-3 py-2 text-sm font-medium transition-colors border-b-2 ${
              tab === t.id
                ? "border-tmc-gold-dark text-tmc-dark"
                : "border-transparent text-muted-foreground hover:text-tmc-dark"
            }`}
          >
            {t.label}
            {t.id === "review" && reviewCount(backlog.data) > 0 && (
              <span className="ml-1.5 rounded bg-tmc-gold/30 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-tmc-dark">
                {reviewCount(backlog.data)}
              </span>
            )}
          </button>
        ))}
      </div>

      {tab === "week" && (
        <WeekView
          d={d}
          anchorIso={anchorIso}
          setAnchorIso={setAnchorIso}
          onChanged={refreshAll}
          tasksByPost={tasksByPost}
          suggestions={suggestions}
          focusPostId={focusPostId}
          onFocusConsumed={() => setFocusPostId(null)}
        />
      )}
      {tab === "backlog" && <BacklogView state={backlog} onChanged={refreshAll} />}
      {tab === "review" && <ReviewView state={backlog} onChanged={refreshAll} />}
      {tab === "coverage" && <CoverageView d={d} />}
      {tab === "settings" && isAdmin && <SettingsView d={d} onChanged={refreshAll} />}

      <Toaster />
    </div>
  );
}

// ─── Week view ───────────────────────────────────────────────────────────

function WeekView({
  d,
  anchorIso,
  setAnchorIso,
  onChanged,
  tasksByPost,
  suggestions,
  focusPostId,
  onFocusConsumed,
}: {
  d: ContentDashboard;
  anchorIso: string;
  setAnchorIso: (v: string) => void;
  onChanged: () => void;
  tasksByPost: Map<number, TaskWithRefs[]>;
  /** Backlog requests suggested for a post's slot, by post id. */
  suggestions: Map<number, BacklogItem[]>;
  focusPostId: number | null;
  onFocusConsumed: () => void;
}) {
  const dates = weekDates(anchorIso);
  const weekStart = dates[0];
  const weekEnd = dates[6];
  const today = new Date();

  const tracked = d.clients.filter(
    (c) => c.isActive && c.weeklyPostTarget && c.weeklyPostTarget > 0,
  );

  const postsInWeek = d.posts.filter(
    (p) => p.scheduledDate >= weekStart && p.scheduledDate <= weekEnd,
  );

  const progress = computeProgress(postsInWeek, weekStart, today);

  // Pillar + funnel weekly mix
  const pillarMix = coverage(postsInWeek, d.pillars, "pillarId");
  const funnelMix = coverage(postsInWeek, d.funnelStages, "funnelStageId");

  function shiftWeek(weeks: number) {
    setAnchorIso(toIsoDate(addDays(parseIsoDate(anchorIso), 7 * weeks)));
  }
  // The "current production week" is whatever week we're approving FOR
  // this Friday — i.e. the week starting next Monday.
  const productionWeekIso = toIsoDate(addDays(startOfWeek(new Date()), 7));
  const isProductionWeek = weekStart === productionWeekIso;
  function jumpToProductionWeek() {
    setAnchorIso(productionWeekIso);
  }

  return (
    <div className="space-y-4">
      {/* Week picker — stacks on mobile, inline on sm+ */}
      <div className="space-y-2 sm:space-y-0 sm:flex sm:items-center sm:justify-between sm:flex-wrap sm:gap-3">
        <div className="flex items-center justify-between sm:justify-start gap-2 flex-wrap">
          <Button
            variant="outline"
            size="sm"
            onClick={() => shiftWeek(-1)}
            aria-label="Previous week"
          >
            ←
          </Button>
          <div className="font-semibold text-tmc-dark text-center flex-1 sm:flex-none sm:min-w-44">
            Week of {weekLabel(anchorIso)}
            {isProductionWeek && (
              <span className="ml-2 inline-block text-[10px] font-semibold uppercase tracking-wider bg-tmc-gold/30 text-tmc-dark px-1.5 py-0.5 rounded">
                Current
              </span>
            )}
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => shiftWeek(1)}
            aria-label="Next week"
          >
            →
          </Button>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {!isProductionWeek && (
            <Button variant="ghost" size="sm" onClick={jumpToProductionWeek}>
              ← Current week
            </Button>
          )}
          <PostDialog
            mode="create"
            d={d}
            onSaved={onChanged}
            defaultDate={weekStart}
          />
        </div>
      </div>

      {/* Progress */}
      <ProgressCard progress={progress} />

      {/* Weekly mix (pillar + funnel) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <MixCard title="Pillar mix this week" buckets={pillarMix} />
        <MixCard title="Funnel stage mix this week" buckets={funnelMix} />
      </div>

      {/* Grid: clients × days */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">By client</CardTitle>
        </CardHeader>
        <CardContent>
          {tracked.length === 0 ? (
            <p className="text-sm text-muted-foreground italic">
              No clients are in the content pipeline yet. Go to Settings → opt clients in
              by setting their weekly post target.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wider text-tmc-slate border-b">
                    <th className="px-2 py-2 sticky left-0 bg-card min-w-32">Client</th>
                    {dates.map((iso, i) => (
                      <DayHeader key={iso} iso={iso} dayIndex={i} />
                    ))}
                    <th className="px-2 py-2 text-right">This wk</th>
                  </tr>
                </thead>
                <tbody>
                  {tracked.map((c) => {
                    const clientPosts = postsInWeek.filter((p) => p.clientId === c.id);
                    return (
                      <ClientRow
                        key={c.id}
                        client={c}
                        dates={dates}
                        posts={clientPosts}
                        d={d}
                        onChanged={onChanged}
                        tasksByPost={tasksByPost}
                        suggestions={suggestions}
                        focusPostId={focusPostId}
                        onFocusConsumed={onFocusConsumed}
                      />
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function DayHeader({ iso, dayIndex }: { iso: string; dayIndex: number }) {
  const date = parseIsoDate(iso);
  const isToday = toIsoDate(new Date()) === iso;
  const dayNames = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  return (
    <th
      className={`px-2 py-2 text-left font-medium ${isToday ? "text-tmc-gold-dark" : ""}`}
    >
      <div className="text-[10px]">{dayNames[dayIndex]}</div>
      <div className="text-sm">{date.getDate()}</div>
    </th>
  );
}

function ClientRow({
  client,
  dates,
  posts,
  d,
  onChanged,
  tasksByPost,
  suggestions,
  focusPostId,
  onFocusConsumed,
}: {
  client: ContentClient;
  dates: string[];
  posts: ContentPost[];
  d: ContentDashboard;
  onChanged: () => void;
  tasksByPost: Map<number, TaskWithRefs[]>;
  suggestions: Map<number, BacklogItem[]>;
  focusPostId: number | null;
  onFocusConsumed: () => void;
}) {
  const [openPost, setOpenPost] = useState<ContentPost | null>(null);
  const total = posts.length;
  const target = client.weeklyPostTarget ?? 0;
  const targetMet = total >= target;

  return (
    <tr className="border-b last:border-b-0">
      <td className="px-2 py-2 sticky left-0 bg-card align-top">
        <div className="font-medium">{client.name}</div>
        <div className={`text-xs ${targetMet ? "text-green-700" : "text-yellow-700"}`}>
          {total}/{target} planned
        </div>
      </td>
      {dates.map((iso) => {
        const postsForDay = posts.filter((p) => p.scheduledDate === iso);
        return (
          <td key={iso} className="px-2 py-2 align-top min-w-32">
            <div className="space-y-1">
              {postsForDay.map((p) => {
                const suggested = suggestions.get(p.id)?.length ?? 0;
                return (
                  <div key={p.id}>
                    <PostChip
                      post={p}
                      d={d}
                      onChanged={onChanged}
                      tasks={tasksByPost.get(p.id) ?? []}
                      forceOpen={p.id === focusPostId}
                      onFocusConsumed={onFocusConsumed}
                    />
                    {suggested > 0 && (
                      <button
                        type="button"
                        onClick={() => setOpenPost(p)}
                        className="mt-1 w-full rounded-md bg-tmc-gold/30 px-2 py-1 text-left text-[11px] font-semibold text-tmc-dark transition-colors hover:bg-tmc-gold/50"
                      >
                        {suggested === 1 ? "1 suggestion" : `${suggested} suggestions`}
                      </button>
                    )}
                  </div>
                );
              })}
              <PostDialog
                mode="create"
                d={d}
                onSaved={onChanged}
                defaultDate={iso}
                defaultClientId={client.id}
                compact
              />
            </div>
          </td>
        );
      })}
      <td className="px-2 py-2 text-right align-top">
        <div className="text-lg font-bold tabular-nums">{total}</div>
        {openPost && suggestions.has(openPost.id) && (
          <SuggestionDialog
            post={openPost}
            items={suggestions.get(openPost.id) ?? []}
            onClose={() => setOpenPost(null)}
            onChanged={onChanged}
          />
        )}
      </td>
    </tr>
  );
}

function PostChip({
  post,
  d,
  onChanged,
  tasks,
  forceOpen,
  onFocusConsumed,
}: {
  post: ContentPost;
  d: ContentDashboard;
  onChanged: () => void;
  tasks: TaskWithRefs[];
  forceOpen?: boolean;
  onFocusConsumed?: () => void;
}) {
  const status = statusMeta(post.status);
  const pillar = d.pillars.find((p) => p.id === post.pillarId);
  const stage = d.funnelStages.find((s) => s.id === post.funnelStageId);
  const assignee = d.userOptions.find((u) => u.id === post.assignedTo);
  const openTasks = tasks.filter(
    (t) => t.status === "pending" || t.status === "in_progress",
  );

  return (
    <PostDialog
      mode="edit"
      post={post}
      d={d}
      onSaved={onChanged}
      forceOpen={forceOpen}
      onFocusConsumed={onFocusConsumed}
      trigger={
        <button
          type="button"
          className="block w-full text-left rounded-md border bg-card hover:shadow-sm transition-shadow px-2 py-1.5 text-xs"
          style={{ borderLeft: `3px solid ${status.color}` }}
        >
          <div className="flex items-start gap-1 justify-between">
            <div className="font-medium truncate min-w-0">
              {post.editNotes && (
                <span
                  className="inline-block w-1.5 h-1.5 rounded-full bg-amber-500 mr-1 align-middle"
                  title="Edits requested"
                />
              )}
              {post.title}
            </div>
            {assignee && (
              <span
                className="shrink-0 text-[9px] font-bold uppercase bg-tmc-slate/15 text-tmc-slate rounded-full px-1.5 py-0.5 leading-none"
                title={`Assigned to ${assignee.name ?? assignee.email}`}
              >
                {initials(assignee.name ?? assignee.email)}
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-1 mt-0.5">
            {pillar && <Pill bg={pillar.color}>{pillar.name}</Pill>}
            {stage && <Pill bg={stage.color}>{stage.name}</Pill>}
            {post.backlogItemId != null && (
              <span className="inline-block rounded bg-tmc-gold/30 px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wide text-tmc-dark">
                Client request
              </span>
            )}
          </div>
          <div
            className="text-[10px] uppercase tracking-wide mt-0.5 flex items-center justify-between gap-1"
            style={{ color: status.color }}
          >
            <span>{status.label}</span>
            {openTasks.length > 0 && (
              <span
                className="text-[10px] font-semibold bg-tmc-gold/30 text-tmc-dark px-1.5 py-0.5 rounded normal-case tracking-normal"
                title={`${openTasks.length} open task${openTasks.length === 1 ? "" : "s"}`}
              >
                {openTasks.length} task{openTasks.length === 1 ? "" : "s"}
              </span>
            )}
          </div>
        </button>
      }
    />
  );
}

function Pill({ bg, children }: { bg: string; children: React.ReactNode }) {
  return (
    <span
      className="inline-block text-[9px] font-medium px-1.5 py-0.5 rounded text-white uppercase tracking-wide"
      style={{ backgroundColor: `#${bg}` }}
    >
      {children}
    </span>
  );
}

function initials(nameOrEmail: string): string {
  const base = nameOrEmail.includes("@")
    ? nameOrEmail.split("@")[0]
    : nameOrEmail;
  const parts = base.split(/[\s._-]+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function ProgressCard({
  progress,
}: {
  progress: ReturnType<typeof computeProgress>;
}) {
  const tone =
    progress.daysUntilDeadline < 0
      ? "danger"
      : progress.onTrack
        ? "good"
        : "warn";
  const ringClass =
    tone === "good"
      ? "ring-1 ring-green-300 bg-green-50/40"
      : tone === "warn"
        ? "ring-1 ring-yellow-300 bg-yellow-50/40"
        : "ring-1 ring-red-300 bg-red-50/40";

  const deadlineDate = parseIsoDate(progress.fridayDeadline);
  const deadlineLabel = `Fri ${deadlineDate.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  })}`;

  return (
    <Card className={ringClass}>
      <CardContent className="py-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-4">
          <div className="min-w-0">
            <div className="text-xs uppercase tracking-widest text-muted-foreground">
              Completion progress for this week's content
            </div>
            <div className="text-3xl font-bold tabular-nums text-tmc-dark mt-1">
              {progress.completed}/{progress.total}{" "}
              <span className="text-base font-normal text-muted-foreground">
                ({progress.pctCompleted}%)
              </span>
            </div>
            <div className="text-sm mt-1">
              {progress.daysUntilDeadline < 0 ? (
                <span className="text-red-700 font-medium">
                  {Math.abs(progress.daysUntilDeadline)} day{Math.abs(progress.daysUntilDeadline) === 1 ? "" : "s"} past deadline ({deadlineLabel})
                </span>
              ) : progress.daysUntilDeadline === 0 ? (
                <span className="text-yellow-700 font-medium">
                  Today is the deadline ({deadlineLabel}) — target: 100%
                </span>
              ) : (
                <span className="text-muted-foreground">
                  Completion deadline: {deadlineLabel} ·{" "}
                  {progress.daysUntilDeadline} day{progress.daysUntilDeadline === 1 ? "" : "s"} out · target today:{" "}
                  <strong>{progress.targetPctToday}%</strong>
                </span>
              )}
            </div>
          </div>
          <div className="w-full sm:flex-1 sm:min-w-44 sm:max-w-md space-y-2">
            <SegmentedProgressBar
              byStatus={progress.byStatus}
              total={progress.total}
              target={progress.targetPctToday}
            />
            <StatusLegend byStatus={progress.byStatus} />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// Segments fill left→right by pipeline maturity: completed first (the
// "done" green), then review, drafting, and finally still-idea. The
// target marker shows where the COMPLETED edge should reach today.
const PROGRESS_ORDER: PostStatus[] = ["completed", "review", "drafting", "idea"];

function SegmentedProgressBar({
  byStatus,
  total,
  target,
}: {
  byStatus: Record<PostStatus, number>;
  total: number;
  target: number;
}) {
  if (total === 0) {
    return <div className="h-4 bg-muted rounded-full" />;
  }
  return (
    <div className="relative h-4 bg-muted rounded-full overflow-hidden flex">
      {PROGRESS_ORDER.map((status) => {
        const count = byStatus[status];
        if (count === 0) return null;
        const meta = statusMeta(status);
        const pct = (count / total) * 100;
        return (
          <div
            key={status}
            className="h-full transition-all"
            style={{ width: `${pct}%`, backgroundColor: meta.color }}
            title={`${meta.label}: ${count}`}
          />
        );
      })}
      {target > 0 && target < 100 && (
        <div
          className="absolute top-0 bottom-0 w-0.5 bg-tmc-dark"
          style={{ left: `${target}%` }}
          title={`Completed target today: ${target}%`}
        />
      )}
    </div>
  );
}

function StatusLegend({
  byStatus,
}: {
  byStatus: Record<PostStatus, number>;
}) {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1">
      {PROGRESS_ORDER.map((status) => {
        const meta = statusMeta(status);
        const count = byStatus[status];
        return (
          <span
            key={status}
            className={`inline-flex items-center gap-1 text-[11px] ${
              count === 0 ? "text-muted-foreground/50" : "text-muted-foreground"
            }`}
          >
            <span
              className="w-2 h-2 rounded-full"
              style={{ backgroundColor: meta.color }}
            />
            <span className="tabular-nums font-medium">{count}</span>
            {meta.label}
          </span>
        );
      })}
    </div>
  );
}

function MixCard({
  title,
  buckets,
}: {
  title: string;
  buckets: ReturnType<typeof coverage>;
}) {
  const total = buckets.reduce((s, b) => s + b.count, 0);
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium uppercase tracking-widest text-muted-foreground">
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {total === 0 ? (
          <p className="text-xs text-muted-foreground italic">No posts yet</p>
        ) : (
          <div className="space-y-1.5">
            {buckets.map((b) => (
              <CoverageRow key={b.id} bucket={b} barWidth={24} />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** Single row in a mix / coverage card. Shows actual + target tick + delta. */
function CoverageRow({
  bucket: b,
  barWidth,
}: {
  bucket: ReturnType<typeof coverage>[number];
  barWidth: number;
}) {
  const widthClass = barWidth === 20 ? "w-20" : "w-24";
  return (
    <div className="flex items-center gap-2 text-xs">
      <div
        className="w-2 h-2 rounded-sm shrink-0"
        style={{ backgroundColor: `#${b.color}` }}
      />
      <span className="flex-1 truncate">{b.name}</span>
      <span className="font-semibold tabular-nums">
        {b.count} ({b.pct}%)
      </span>
      {b.targetPct != null && <DeltaPill delta={b.delta ?? 0} target={b.targetPct} />}
      <div className={`${widthClass} h-1.5 bg-muted rounded-full overflow-hidden relative shrink-0`}>
        <div
          className="h-full"
          style={{ backgroundColor: `#${b.color}`, width: `${Math.min(b.pct, 100)}%` }}
        />
        {b.targetPct != null && b.targetPct > 0 && b.targetPct < 100 && (
          <div
            className="absolute top-[-2px] bottom-[-2px] w-0.5 bg-tmc-dark"
            style={{ left: `${b.targetPct}%` }}
            title={`Target ${b.targetPct}%`}
          />
        )}
      </div>
    </div>
  );
}

function DeltaPill({ delta, target }: { delta: number; target: number }) {
  const abs = Math.abs(delta);
  // ±5% = on track; ±10% = warning; beyond = bad
  const tone =
    abs <= 5 ? "good" : abs <= 10 ? "warn" : "bad";
  const cls = {
    good: "bg-green-100 text-green-800",
    warn: "bg-yellow-100 text-yellow-800",
    bad: "bg-red-100 text-red-800",
  }[tone];
  const sign = delta > 0 ? "+" : "";
  return (
    <span
      className={`text-[10px] font-semibold px-1.5 py-0.5 rounded tabular-nums ${cls}`}
      title={`Target ${target}%`}
    >
      {sign}
      {delta}%
    </span>
  );
}

// ─── Post dialog ─────────────────────────────────────────────────────────

function PostDialog({
  mode,
  post,
  d,
  onSaved,
  defaultDate,
  defaultClientId,
  compact,
  trigger,
  forceOpen,
  onFocusConsumed,
}: {
  mode: "create" | "edit";
  post?: ContentPost;
  d: ContentDashboard;
  onSaved: () => void;
  defaultDate?: string;
  defaultClientId?: number;
  compact?: boolean;
  trigger?: React.ReactNode;
  forceOpen?: boolean;
  onFocusConsumed?: () => void;
}) {
  const tracked = d.clients.filter(
    (c) => c.isActive && c.weeklyPostTarget && c.weeklyPostTarget > 0,
  );

  const defaultAssigneeRaw = d.settings?.default_post_assignee_id;
  const defaultAssigneeId =
    defaultAssigneeRaw != null && defaultAssigneeRaw !== ""
      ? Number(defaultAssigneeRaw)
      : null;
  const defaultEstRaw = d.settings?.default_post_estimated_minutes;
  const defaultEstMinutes =
    defaultEstRaw != null && defaultEstRaw !== ""
      ? Number(defaultEstRaw)
      : null;

  const assigneeFor = (clientId: number) =>
    d.clients.find((c) => c.id === clientId)?.postAssigneeId ?? defaultAssigneeId;
  const startClientId = post?.clientId ?? defaultClientId ?? tracked[0]?.id ?? 0;

  const [open, setOpen] = useState(false);
  // forceOpen comes from a /tasks deep link — flip open=true once, then
  // tell the parent to clear the focused id so re-renders don't keep
  // re-opening it after the user closes the dialog.
  useEffect(() => {
    if (forceOpen) {
      setOpen(true);
      onFocusConsumed?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [forceOpen]);

  const [form, setForm] = useState<{
    clientId: number;
    title: string;
    pillarId: number | null;
    funnelStageId: number | null;
    scheduledDate: string;
    platform: string;
    status: PostStatus;
    assignedTo: number | null;
    reviewerId: number | null;
    estimatedMinutes: number | null;
    notes: string;
    clearEditNotes: boolean;
  }>({
    clientId: startClientId,
    title: post?.title ?? "",
    pillarId: post?.pillarId ?? d.pillars[0]?.id ?? null,
    funnelStageId: post?.funnelStageId ?? d.funnelStages[0]?.id ?? null,
    scheduledDate: post?.scheduledDate ?? defaultDate ?? toIsoDate(new Date()),
    platform: post?.platform ?? "",
    status: post?.status ?? "idea",
    assignedTo: post?.assignedTo ?? assigneeFor(startClientId),
    reviewerId: post?.reviewerId ?? null,
    estimatedMinutes: post?.estimatedMinutes ?? defaultEstMinutes,
    notes: post?.notes ?? "",
    clearEditNotes: false,
  });
  const [saving, setSaving] = useState(false);

  const tagsRequired = form.status === "completed";
  const missingPillar = tagsRequired && form.pillarId == null;
  const missingFunnel = tagsRequired && form.funnelStageId == null;
  const missingReviewer = form.status === "review" && form.reviewerId == null;

  async function submit() {
    if (!form.clientId || !form.title.trim() || !form.scheduledDate) {
      toast.error("Client, title, and date required");
      return;
    }
    if (missingPillar || missingFunnel) {
      toast.error(
        "Pillar and funnel stage are required to mark a post completed.",
      );
      return;
    }
    if (missingReviewer) {
      toast.error("Pick a reviewer to move this post to Review.");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        clientId: form.clientId,
        title: form.title,
        pillarId: form.pillarId,
        funnelStageId: form.funnelStageId,
        scheduledDate: form.scheduledDate,
        platform: form.platform || null,
        status: form.status,
        assignedTo: form.assignedTo ?? null,
        reviewerId: form.reviewerId ?? null,
        estimatedMinutes: form.estimatedMinutes,
        notes: form.notes || null,
        ...(form.clearEditNotes
          ? { editNotes: null, editRequestedBy: null, editRequestedAt: null }
          : {}),
      };
      if (mode === "create") {
        await content.createPost(payload);
        toast.success("Post added");
      } else {
        await content.updatePost(post!.id, payload);
        toast.success("Saved");
      }
      setOpen(false);
      onSaved();
    } catch (e) {
      toast.error(`Save failed: ${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!post) return;
    try {
      await content.deletePost(post.id);
      toast.success("Deleted");
      setOpen(false);
      onSaved();
    } catch (e) {
      toast.error(`Delete failed: ${(e as Error).message}`);
    }
  }

  const defaultTrigger =
    mode === "create" ? (
      compact ? (
        <button
          type="button"
          className="w-full text-[10px] text-muted-foreground hover:text-tmc-gold-dark border border-dashed border-border hover:border-tmc-gold-dark rounded-md py-1 transition-colors"
        >
          + Add
        </button>
      ) : (
        <Button size="sm" className="bg-tmc-gold text-tmc-dark hover:bg-tmc-gold-dark">
          Add post
        </Button>
      )
    ) : (
      <Button size="sm" variant="ghost">Edit</Button>
    );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger ?? defaultTrigger}</DialogTrigger>
      <DialogContent className="w-[calc(100vw-1rem)] max-w-md sm:max-w-lg max-h-[calc(100vh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {mode === "create" ? "New content post" : "Edit post"}
          </DialogTitle>
          <DialogDescription>
            Idea → Drafting → Review → Completed. Mark Completed only when
            approved. Pillar + funnel are required at that point.
          </DialogDescription>
        </DialogHeader>
        {post?.editNotes && (
          <div className="rounded-md border-l-2 border-amber-400 bg-amber-50 px-3 py-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-amber-800">
                Edits requested
              </span>
              <button
                type="button"
                className="text-[10px] text-amber-800 hover:underline"
                onClick={() =>
                  setForm({ ...form, clearEditNotes: true })
                }
              >
                {form.clearEditNotes ? "will clear on save" : "clear"}
              </button>
            </div>
            <p className={`text-xs text-tmc-dark mt-1 whitespace-pre-wrap ${form.clearEditNotes ? "line-through opacity-50" : ""}`}>
              {post.editNotes}
            </p>
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Title</Label>
            <Input
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="e.g. Spring promo announcement"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Client</Label>
            <Select
              value={String(form.clientId || "")}
              onValueChange={(v) => {
                const clientId = Number(v);
                // Follow the client's usual person, unless someone else was picked.
                const untouched = mode === "create" && form.assignedTo === assigneeFor(form.clientId);
                setForm({
                  ...form,
                  clientId,
                  assignedTo: untouched ? assigneeFor(clientId) : form.assignedTo,
                });
              }}
            >
              <SelectTrigger className="w-full"><SelectValue placeholder="Select client" /></SelectTrigger>
              <SelectContent>
                {tracked.map((c) => (
                  <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Scheduled date</Label>
            <Input
              type="date"
              value={form.scheduledDate}
              onChange={(e) => setForm({ ...form, scheduledDate: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label className={missingPillar ? "text-red-700" : ""}>
              Pillar{tagsRequired && " *"}
            </Label>
            <Select
              value={form.pillarId != null ? String(form.pillarId) : "none"}
              onValueChange={(v) =>
                setForm({ ...form, pillarId: v === "none" ? null : Number(v) })
              }
            >
              <SelectTrigger className={`w-full ${missingPillar ? "ring-2 ring-red-300" : ""}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">— not set —</SelectItem>
                {d.pillars.map((p) => (
                  <SelectItem key={p.id} value={String(p.id)}>{p.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {missingPillar && (
              <p className="text-[11px] text-red-700">Required to complete.</p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label className={missingFunnel ? "text-red-700" : ""}>
              Funnel stage{tagsRequired && " *"}
            </Label>
            <Select
              value={form.funnelStageId != null ? String(form.funnelStageId) : "none"}
              onValueChange={(v) =>
                setForm({ ...form, funnelStageId: v === "none" ? null : Number(v) })
              }
            >
              <SelectTrigger className={`w-full ${missingFunnel ? "ring-2 ring-red-300" : ""}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">— not set —</SelectItem>
                {d.funnelStages.map((s) => (
                  <SelectItem key={s.id} value={String(s.id)}>{s.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {missingFunnel && (
              <p className="text-[11px] text-red-700">Required to complete.</p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label>Status</Label>
            <Select
              value={form.status}
              onValueChange={(v) => setForm({ ...form, status: v as PostStatus })}
            >
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                {STATUSES.map((s) => (
                  <SelectItem key={s.id} value={s.id}>{s.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Platform (optional)</Label>
            <Input
              value={form.platform}
              onChange={(e) => setForm({ ...form, platform: e.target.value })}
              placeholder="Instagram, LinkedIn, Blog…"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Assigned to</Label>
            <Select
              value={form.assignedTo == null ? "__none__" : String(form.assignedTo)}
              onValueChange={(v) =>
                setForm({
                  ...form,
                  assignedTo: v === "__none__" ? null : Number(v),
                })
              }
            >
              <SelectTrigger className="w-full"><SelectValue placeholder="Unassigned" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Unassigned</SelectItem>
                {d.userOptions.map((u) => (
                  <SelectItem key={u.id} value={String(u.id)}>
                    {u.name ?? u.email}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>
              Reviewer{" "}
              {form.status === "review" && (
                <span className="text-red-600">*</span>
              )}
            </Label>
            <Select
              value={form.reviewerId == null ? "__none__" : String(form.reviewerId)}
              onValueChange={(v) =>
                setForm({
                  ...form,
                  reviewerId: v === "__none__" ? null : Number(v),
                })
              }
            >
              <SelectTrigger
                className={`w-full ${missingReviewer ? "border-red-400" : ""}`}
              >
                <SelectValue placeholder="None" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">None</SelectItem>
                {d.userOptions.map((u) => (
                  <SelectItem key={u.id} value={String(u.id)}>
                    {u.name ?? u.email}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-[11px] text-muted-foreground">
              When status is Review, this post moves to the reviewer's task
              list.
            </p>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Estimated minutes</Label>
            <Input
              type="number"
              min={0}
              value={form.estimatedMinutes ?? ""}
              onChange={(e) =>
                setForm({
                  ...form,
                  estimatedMinutes:
                    e.target.value === "" ? null : Number(e.target.value),
                })
              }
              placeholder={defaultEstMinutes ? String(defaultEstMinutes) : "—"}
            />
            <p className="text-[11px] text-muted-foreground">
              Rolls into the assignee's "Est. time" stat on /tasks.
            </p>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Notes</Label>
            <textarea
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              rows={3}
              className="w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm"
            />
          </div>
        </div>
        <DialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:gap-0">
          {mode === "edit" && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="ghost" className="text-destructive sm:mr-auto w-full sm:w-auto">
                  Delete
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent className="w-[calc(100vw-1rem)] max-w-md">
                <AlertDialogHeader>
                  <AlertDialogTitle>Delete this post?</AlertDialogTitle>
                  <AlertDialogDescription>Can't be undone.</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={remove}>Delete</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
          <Button
            variant="outline"
            onClick={() => setOpen(false)}
            className="w-full sm:w-auto"
          >
            Cancel
          </Button>
          <Button
            onClick={submit}
            disabled={saving}
            className="bg-tmc-gold text-tmc-dark hover:bg-tmc-gold-dark w-full sm:w-auto"
          >
            {saving ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Coverage view ───────────────────────────────────────────────────────

const WINDOWS = [30, 60, 90] as const;
type Window = (typeof WINDOWS)[number];

function CoverageView({ d }: { d: ContentDashboard }) {
  const [windowDays, setWindowDays] = useState<Window>(30);

  // Rolling window ending today (inclusive). Past content only —
  // anything with a scheduled_date in the window counts toward coverage
  // regardless of status, since the work was planned for that date.
  const today = new Date();
  const todayIso = toIsoDate(today);
  const startDate = addDays(today, -windowDays + 1);
  const startIso = toIsoDate(startDate);

  const windowPosts = d.posts.filter(
    (p) => p.scheduledDate >= startIso && p.scheduledDate <= todayIso,
  );

  const tracked = d.clients.filter(
    (c) => c.isActive && c.weeklyPostTarget && c.weeklyPostTarget > 0,
  );

  const rangeLabel = `${startDate.toLocaleDateString(undefined, { month: "short", day: "numeric" })} – ${today.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`;

  // Agency-wide
  const agencyPillar = coverage(windowPosts, d.pillars, "pillarId");
  const agencyFunnel = coverage(windowPosts, d.funnelStages, "funnelStageId");

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="text-sm text-muted-foreground">
          Rolling <strong>{windowDays}-day</strong> window · {rangeLabel} ·{" "}
          <strong>{windowPosts.length}</strong> posts
        </div>
        <div className="inline-flex rounded-md border bg-card p-0.5">
          {WINDOWS.map((w) => (
            <button
              key={w}
              onClick={() => setWindowDays(w)}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors ${
                windowDays === w
                  ? "bg-tmc-gold text-tmc-dark"
                  : "text-muted-foreground hover:text-tmc-dark"
              }`}
            >
              {w} days
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <MixCard
          title={`Pillar mix — agency-wide`}
          buckets={agencyPillar}
        />
        <MixCard
          title={`Funnel stage mix — agency-wide`}
          buckets={agencyFunnel}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Per client</CardTitle>
        </CardHeader>
        <CardContent>
          {tracked.length === 0 ? (
            <p className="text-sm text-muted-foreground italic">
              No clients in the pipeline yet.
            </p>
          ) : (
            <div className="space-y-4">
              {tracked.map((c) => {
                const clientPosts = windowPosts.filter((p) => p.clientId === c.id);
                const pillarCov = coverage(clientPosts, d.pillars, "pillarId");
                const funnelCov = coverage(clientPosts, d.funnelStages, "funnelStageId");
                return (
                  <div key={c.id} className="border rounded-md p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="font-medium">{c.name}</div>
                      <div className="text-xs text-muted-foreground">
                        {clientPosts.length} posts in last {windowDays} days
                      </div>
                    </div>
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                      <CoverageBlock title="Pillars" buckets={pillarCov} />
                      <CoverageBlock title="Funnel stages" buckets={funnelCov} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function CoverageBlock({
  title,
  buckets,
}: {
  title: string;
  buckets: ReturnType<typeof coverage>;
}) {
  const total = buckets.reduce((s, b) => s + b.count, 0);
  return (
    <div>
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold mb-1">
        {title}
      </div>
      {total === 0 ? (
        <p className="text-xs text-muted-foreground italic">—</p>
      ) : (
        <div className="space-y-1">
          {buckets.map((b) => (
            <CoverageRow key={b.id} bucket={b} barWidth={20} />
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Settings view ───────────────────────────────────────────────────────

function SettingsView({ d, onChanged }: { d: ContentDashboard; onChanged: () => void }) {
  return (
    <div className="space-y-4">
      <DefaultAssigneeCard d={d} onChanged={onChanged} />
      <DefaultEstMinutesCard d={d} onChanged={onChanged} />
      <BacklogAlertCard d={d} onChanged={onChanged} />
      <PillarsCard pillars={d.pillars} onChanged={onChanged} />
      <FunnelStagesCard stages={d.funnelStages} onChanged={onChanged} />
      <ClientTargetsCard d={d} onChanged={onChanged} />
    </div>
  );
}

function DefaultEstMinutesCard({
  d,
  onChanged,
}: {
  d: ContentDashboard;
  onChanged: () => void;
}) {
  const current = d.settings?.default_post_estimated_minutes;
  const [value, setValue] = useState<string>(
    current != null && current !== "" ? String(current) : "",
  );

  async function save(next: string) {
    const trimmed = next.trim();
    if (trimmed !== "") {
      const n = Number(trimmed);
      if (!Number.isFinite(n) || n < 0) {
        toast.error("Enter a non-negative number.");
        return;
      }
    }
    try {
      await content.updateSetting(
        "default_post_estimated_minutes",
        trimmed === "" ? null : Number(trimmed),
      );
      toast.success("Default estimate updated.");
      onChanged();
    } catch (e) {
      toast.error(`Save failed: ${(e as Error).message}`);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Default post time estimate</CardTitle>
        <p className="text-xs text-muted-foreground mt-1">
          Pre-fills the "Estimated minutes" field on new posts. Per-post
          overrides are still respected — this is just the starting value.
        </p>
      </CardHeader>
      <CardContent>
        <div className="flex items-center gap-2 max-w-xs">
          <Input
            type="number"
            min={0}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onBlur={() => save(value)}
            placeholder="45"
            className="w-24 tabular-nums"
          />
          <span className="text-sm text-muted-foreground">minutes</span>
        </div>
      </CardContent>
    </Card>
  );
}

function BacklogAlertCard({ d, onChanged }: { d: ContentDashboard; onChanged: () => void }) {
  const [value, setValue] = useState(d.settings?.backlog_alert_days ?? String(DEFAULT_ALERT_DAYS));

  async function save() {
    const n = Number(value);
    if (!Number.isInteger(n) || n < 1 || n > 90) {
      toast.error("Enter 1 to 90 days.");
      return;
    }
    if (String(n) === (d.settings?.backlog_alert_days ?? String(DEFAULT_ALERT_DAYS))) return;
    try {
      await content.updateSetting("backlog_alert_days", n);
      toast.success("Backlog warning updated.");
      onChanged();
    } catch (e) {
      toast.error(`Save failed: ${(e as Error).message}`);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Backlog warning</CardTitle>
        <p className="text-xs text-muted-foreground mt-1">
          Backlog items with no slot are flagged on the Review tab this many days before their
          post by date.
        </p>
      </CardHeader>
      <CardContent>
        <div className="flex items-center gap-2 max-w-xs">
          <Input
            type="number"
            min={1}
            max={90}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onBlur={save}
            aria-label="Days before the post by date"
            className="w-24 tabular-nums"
          />
          <span className="text-sm text-muted-foreground">days</span>
        </div>
      </CardContent>
    </Card>
  );
}

function DefaultAssigneeCard({
  d,
  onChanged,
}: {
  d: ContentDashboard;
  onChanged: () => void;
}) {
  const current = d.settings?.default_post_assignee_id;
  const value =
    current != null && current !== "" ? current : "__none__";

  async function save(next: string) {
    try {
      await content.updateSetting(
        "default_post_assignee_id",
        next === "__none__" ? null : Number(next),
      );
      toast.success("Default assignee updated.");
      onChanged();
    } catch (e) {
      toast.error(`Save failed: ${(e as Error).message}`);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Default post assignee</CardTitle>
        <p className="text-xs text-muted-foreground mt-1">
          New social posts get assigned to this person automatically — you
          can reassign individual posts from the post dialog.
        </p>
      </CardHeader>
      <CardContent>
        <Select value={value} onValueChange={save}>
          <SelectTrigger className="w-full max-w-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="__none__">Unassigned</SelectItem>
            {d.userOptions.map((u) => (
              <SelectItem key={u.id} value={String(u.id)}>
                {u.name ?? u.email}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </CardContent>
    </Card>
  );
}

function PillarsCard({
  pillars,
  onChanged,
}: {
  pillars: Pillar[];
  onChanged: () => void;
}) {
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <div>
          <CardTitle className="text-base">Pillars</CardTitle>
          <p className="text-xs text-muted-foreground mt-1">
            The recurring content themes. Rename the seeded ones to match TMC's actual four.
          </p>
        </div>
        <PillarDialog mode="create" onSaved={onChanged} />
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Description</TableHead>
              <TableHead className="text-right">Target</TableHead>
              <TableHead>Color</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {pillars.map((p) => (
              <TableRow key={p.id}>
                <TableCell>
                  <span
                    className="inline-block text-[11px] font-medium px-2 py-0.5 rounded text-white"
                    style={{ backgroundColor: `#${p.color}` }}
                  >
                    {p.name}
                  </span>
                </TableCell>
                <TableCell className="text-sm text-muted-foreground">
                  {p.description ?? "—"}
                </TableCell>
                <TableCell className="text-right tabular-nums font-semibold">
                  {p.targetPct != null ? `${p.targetPct}%` : "—"}
                </TableCell>
                <TableCell className="font-mono text-xs">#{p.color}</TableCell>
                <TableCell className="text-right space-x-1">
                  <PillarDialog mode="edit" pillar={p} onSaved={onChanged} />
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button size="sm" variant="ghost" className="text-destructive">
                        Delete
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Delete {p.name}?</AlertDialogTitle>
                        <AlertDialogDescription>
                          Posts in this pillar will keep their data but no longer
                          be tagged.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                          onClick={async () => {
                            try {
                              await content.deletePillar(p.id);
                              toast.success("Deleted");
                              onChanged();
                            } catch (e) {
                              toast.error(`Failed: ${(e as Error).message}`);
                            }
                          }}
                        >
                          Delete
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function PillarDialog({
  mode,
  pillar,
  onSaved,
}: {
  mode: "create" | "edit";
  pillar?: Pillar;
  onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<{
    name: string;
    description: string;
    color: string;
    sortOrder: number;
    targetPct: number | null;
  }>({
    name: pillar?.name ?? "",
    description: pillar?.description ?? "",
    color: pillar?.color ?? "404E5C",
    sortOrder: pillar?.sortOrder ?? 0,
    targetPct: pillar?.targetPct ?? null,
  });
  const [saving, setSaving] = useState(false);

  async function submit() {
    if (!form.name.trim()) {
      toast.error("Name required");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        description: form.description || null,
        color: form.color.replace(/^#/, ""),
        sortOrder: form.sortOrder,
        targetPct: form.targetPct,
      };
      if (mode === "create") {
        await content.createPillar(payload);
        toast.success("Added");
      } else {
        await content.updatePillar(pillar!.id, payload);
        toast.success("Saved");
      }
      setOpen(false);
      onSaved();
    } catch (e) {
      toast.error(`Save failed: ${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {mode === "create" ? (
          <Button className="bg-tmc-gold text-tmc-dark hover:bg-tmc-gold-dark" size="sm">
            Add pillar
          </Button>
        ) : (
          <Button size="sm" variant="ghost">Edit</Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{mode === "create" ? "Add pillar" : `Edit ${pillar?.name}`}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>Name</Label>
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label>Description</Label>
            <Input
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Color (hex, no #)</Label>
            <Input value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label>Monthly target % (optional)</Label>
            <Input
              type="number"
              min={0}
              max={100}
              value={form.targetPct ?? ""}
              onChange={(e) =>
                setForm({
                  ...form,
                  targetPct: e.target.value === "" ? null : Number(e.target.value),
                })
              }
              placeholder="e.g. 30"
            />
            <p className="text-[11px] text-muted-foreground">
              Used in Coverage tab to flag over/under-indexing. Targets across pillars should add up to ~100%.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label>Sort order</Label>
            <Input
              type="number"
              value={form.sortOrder}
              onChange={(e) => setForm({ ...form, sortOrder: Number(e.target.value) || 0 })}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button
            onClick={submit}
            disabled={saving}
            className="bg-tmc-gold text-tmc-dark hover:bg-tmc-gold-dark"
          >
            {saving ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function FunnelStagesCard({
  stages,
  onChanged,
}: {
  stages: FunnelStage[];
  onChanged: () => void;
}) {
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <div>
          <CardTitle className="text-base">Funnel stages</CardTitle>
          <p className="text-xs text-muted-foreground mt-1">
            Order matters — sort_order goes top of funnel to bottom.
          </p>
        </div>
        <FunnelStageDialog mode="create" onSaved={onChanged} />
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-16">Order</TableHead>
              <TableHead>Name</TableHead>
              <TableHead>Description</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {stages.map((s) => (
              <TableRow key={s.id}>
                <TableCell className="tabular-nums text-muted-foreground">{s.sortOrder}</TableCell>
                <TableCell>
                  <span
                    className="inline-block text-[11px] font-medium px-2 py-0.5 rounded text-white"
                    style={{ backgroundColor: `#${s.color}` }}
                  >
                    {s.name}
                  </span>
                </TableCell>
                <TableCell className="text-sm text-muted-foreground">{s.description ?? "—"}</TableCell>
                <TableCell className="text-right space-x-1">
                  <FunnelStageDialog mode="edit" stage={s} onSaved={onChanged} />
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button size="sm" variant="ghost" className="text-destructive">
                        Delete
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Delete {s.name}?</AlertDialogTitle>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                          onClick={async () => {
                            try {
                              await content.deleteFunnelStage(s.id);
                              toast.success("Deleted");
                              onChanged();
                            } catch (e) {
                              toast.error(`Failed: ${(e as Error).message}`);
                            }
                          }}
                        >
                          Delete
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function FunnelStageDialog({
  mode,
  stage,
  onSaved,
}: {
  mode: "create" | "edit";
  stage?: FunnelStage;
  onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    name: stage?.name ?? "",
    description: stage?.description ?? "",
    color: stage?.color ?? "404E5C",
    sortOrder: stage?.sortOrder ?? 0,
  });
  const [saving, setSaving] = useState(false);

  async function submit() {
    if (!form.name.trim()) {
      toast.error("Name required");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        description: form.description || null,
        color: form.color.replace(/^#/, ""),
        sortOrder: form.sortOrder,
      };
      if (mode === "create") {
        await content.createFunnelStage(payload);
        toast.success("Added");
      } else {
        await content.updateFunnelStage(stage!.id, payload);
        toast.success("Saved");
      }
      setOpen(false);
      onSaved();
    } catch (e) {
      toast.error(`Save failed: ${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {mode === "create" ? (
          <Button className="bg-tmc-gold text-tmc-dark hover:bg-tmc-gold-dark" size="sm">
            Add stage
          </Button>
        ) : (
          <Button size="sm" variant="ghost">Edit</Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{mode === "create" ? "Add funnel stage" : `Edit ${stage?.name}`}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>Name</Label>
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label>Description</Label>
            <Input
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Color (hex, no #)</Label>
            <Input value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label>Sort order (top → bottom of funnel)</Label>
            <Input
              type="number"
              value={form.sortOrder}
              onChange={(e) => setForm({ ...form, sortOrder: Number(e.target.value) || 0 })}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button
            onClick={submit}
            disabled={saving}
            className="bg-tmc-gold text-tmc-dark hover:bg-tmc-gold-dark"
          >
            {saving ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const DAY_CODES = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
type DayCode = (typeof DAY_CODES)[number];
const DAY_LABEL: Record<DayCode, string> = {
  mon: "M",
  tue: "T",
  wed: "W",
  thu: "T",
  fri: "F",
  sat: "S",
  sun: "S",
};

function parseDayCsv(csv: string | null): Set<DayCode> {
  if (!csv) return new Set();
  const out = new Set<DayCode>();
  for (const raw of csv.split(",")) {
    const t = raw.trim().toLowerCase();
    if ((DAY_CODES as readonly string[]).includes(t)) out.add(t as DayCode);
  }
  return out;
}

function ClientTargetsCard({ d, onChanged }: { d: ContentDashboard; onChanged: () => void }) {
  const active = d.clients.filter((c) => c.isActive);
  const defaultUser = d.userOptions.find((u) => String(u.id) === d.settings?.default_post_assignee_id);
  async function setAssignee(id: number, postAssigneeId: number | null) {
    try {
      await finance.updateClient(id, { postAssigneeId });
      toast.success("Updated. New posts go to them; ones already made don't change.");
      onChanged();
    } catch (e) {
      toast.error(`Failed: ${(e as Error).message}`);
    }
  }
  async function setTarget(id: number, target: number | null) {
    try {
      await finance.updateClient(id, { weeklyPostTarget: target });
      toast.success("Updated");
      onChanged();
    } catch (e) {
      toast.error(`Failed: ${(e as Error).message}`);
    }
  }
  async function setDays(id: number, days: Set<DayCode>) {
    try {
      const csv = Array.from(DAY_CODES).filter((d) => days.has(d)).join(",");
      await finance.updateClient(id, { postingDays: csv || null });
      onChanged();
    } catch (e) {
      toast.error(`Failed: ${(e as Error).message}`);
    }
  }
  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div>
          <CardTitle className="text-base">Client weekly post schedule</CardTitle>
          <p className="text-xs text-muted-foreground mt-1">
            Set posts/week to opt a client into the pipeline. Pick the
            fixed days they post on to auto-seed blank slots on the planner
            each week. Leave days blank for ad-hoc scheduling. New posts go to
            the person picked here.
          </p>
        </div>
        <EditInFinance label="Add a client in TMC Finance" />
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Client</TableHead>
              <TableHead className="w-24">Posts/wk</TableHead>
              <TableHead>Posting days</TableHead>
              <TableHead>Assigned to</TableHead>
              <TableHead className="text-right w-24"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {active.map((c) => {
              const days = parseDayCsv(c.postingDays);
              return (
                <TableRow key={c.id}>
                  <TableCell className="font-medium">{c.name}</TableCell>
                  <TableCell>
                    <Input
                      type="number"
                      min={0}
                      max={7}
                      value={c.weeklyPostTarget ?? ""}
                      onChange={(e) => {
                        const v = e.target.value === "" ? null : Number(e.target.value);
                        if (v !== null && (v < 0 || v > 7)) return;
                        void setTarget(c.id, v);
                      }}
                      placeholder="—"
                      className="w-16 text-right tabular-nums"
                    />
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-1">
                      {DAY_CODES.map((dc) => {
                        const on = days.has(dc);
                        return (
                          <button
                            key={dc}
                            type="button"
                            onClick={() => {
                              const next = new Set(days);
                              if (on) next.delete(dc);
                              else next.add(dc);
                              void setDays(c.id, next);
                            }}
                            title={dc.toUpperCase()}
                            className={`w-7 h-7 rounded-md text-[11px] font-semibold transition-colors ${
                              on
                                ? "bg-tmc-gold text-tmc-dark"
                                : "bg-muted text-muted-foreground hover:bg-muted/80"
                            }`}
                          >
                            {DAY_LABEL[dc]}
                          </button>
                        );
                      })}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Select
                      value={c.postAssigneeId == null ? "default" : String(c.postAssigneeId)}
                      onValueChange={(v) => void setAssignee(c.id, v === "default" ? null : Number(v))}
                    >
                      <SelectTrigger className="w-48" aria-label={`Who ${c.name}'s posts go to`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="default">
                          Default{defaultUser && ` (${defaultUser.name ?? defaultUser.email})`}
                        </SelectItem>
                        {d.userOptions.map((u) => (
                          <SelectItem key={u.id} value={String(u.id)}>
                            {u.name ?? u.email}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </TableCell>
                  <TableCell className="text-right">
                    {(c.weeklyPostTarget ?? 0) > 0 || days.size > 0 ? (
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button size="sm" variant="ghost" className="text-destructive h-7 px-2 text-xs">
                            Remove
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Remove {c.name} from the planner?</AlertDialogTitle>
                            <AlertDialogDescription>
                              Clears their weekly target and posting days so they
                              drop off the content grid. Existing posts stay, and
                              the client keeps its finance/billing records — you
                              can re-add them here anytime by setting posts/week.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                            <AlertDialogAction
                              onClick={async () => {
                                try {
                                  await finance.updateClient(c.id, {
                                    weeklyPostTarget: null,
                                    postingDays: null,
                                  });
                                  toast.success(`${c.name} removed from the planner`);
                                  onChanged();
                                } catch (e) {
                                  toast.error(`Failed: ${(e as Error).message}`);
                                }
                              }}
                            >
                              Remove
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    ) : (
                      <span className="text-xs text-muted-foreground italic">not tracked</span>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

