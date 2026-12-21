import { action } from "../../core/actions";
import type { AttentionRow, HostRow, InboxRow, RootHomeModel } from "../../core/models";
import { weekOf } from "../../core/week";
import { formatDay } from "../../lib/format";
import { cx } from "../../lib/cx";
import { ActionButton } from "./ui/ActionButton";
import { ByState, ByStateKey } from "./Home";
import { inboxTracks } from "./InboxPanel";
import { Players, Uptime } from "./WorldFacts";
import { Address } from "./ui/Address";
import { Card, countOf } from "./ui/Card";
import { DayStrip, type Day } from "./ui/DayStrip";
import { Empty, LoadError } from "./ui/Empty";
import { GameName, WorldName, gameTint } from "./ui/GameGlyph";
import { Meter, MeterSkeleton } from "./ui/Meter";
import { useDashboard } from "./ui/Dashboard";
import { Page } from "./ui/Page";
import { PageHeader } from "./ui/PageHeader";
import { Status, wordTone } from "./ui/Status";
import { ThisMonth } from "./Spend";
import { Tick, useArrivals } from "./ui/Tick";
import { TrackList, TrackTitle } from "./ui/TrackList";
import { t } from "../../i18n";

/**
 * The root Home (step 6): every game at once, as a `Dashboard` of cards a person arranges (ADR-0128). Hosts, one row
 * a running host with its 6-hour sparklines, show only while a host runs. A card shows only with its permission.
 */
export function RootHome({ model }: Readonly<{ model: RootHomeModel }>) {
  const loading = model.status === "loading";
  // A row arrives (A9) when it is new to the data, not when a taller card shows more of the same list: each list
  // works its arrivals out over every row the model holds.
  const freshRunning = useArrivals((model.running ?? []).map((row) => row.world.id), model.status === "ready");
  const freshHosts = useArrivals(model.hosts?.status === "ready" ? model.hosts.value.map((row) => row.id) : [], model.hosts?.status === "ready");
  const freshNotes = useArrivals(model.notifications.status === "ready" ? model.notifications.value.map((row) => row.id) : [], model.notifications.status === "ready");
  const players = (model.running ?? []).reduce((sum, row) => sum + (row.players ?? 0), 0);
  const running = model.running && (
    // The card is live while a world runs: its head's rule beats (A22), and holds still when nothing runs.
    <Card body="flush" count={model.running.length} live={model.running.length > 0 ? "beat" : undefined} meta={players > 0 && <><Tick value={players} /> {t("common.playersWord", { count: players })}</>} title={t("home.runningNow")}>
      <TrackList
        arrivals={freshRunning}
        // Nothing runs: the one action is the way to the worlds, where a world starts.
        empty={<Empty action={action("home.openWorlds", t("common.worlds"), () => { window.location.hash = "#/worlds"; })} icon="bedtime" size="sm" title={t("app.nothingOnline")} />}
        label={t("home.runningNow")}
        loading={loading}
        preview={{ href: "#/worlds" }}
        rowKey={(row) => row.world.id}
        rows={model.running}
        tracks={[
          // The game's mark stands before the world's name; its name is the mark's tooltip (owner rule), so no Game column.
          // One line a row (owner rule): the hosting kind lives on the world's page and in the world list, never under the name.
          { id: "world", header: t("common.world"), width: "minmax(160px, 1fr)", compactWidth: "minmax(0, 1fr)", kind: "stack", lines: 1, render: (row) => <TrackTitle href={row.href} title={<WorldName game={row.game} name={row.world.displayName} />} /> },
          { id: "state", header: t("common.state"), width: "auto", render: (row) => <Status status={row.status} /> },
          { id: "uptime", header: t("common.uptime"), width: "110px", kind: "optional", render: (row) => <Uptime since={row.launchedAt} /> },
          { id: "address", header: t("common.address"), width: "minmax(220px, 1.4fr)", kind: "optional", render: (row) => row.address ? <Address address={row.address} copy /> : <span className="c-faint">—</span> },
          { id: "players", header: t("common.players"), width: "80px", compactWidth: "auto", kind: "num", render: (row) => <Players count={row.players} /> },
        ]}
      />
    </Card>
  );
  const hosts = model.hosts && (
    <Card body="flush" count={countOf(model.hosts, (rows) => rows.length)} title={t("home.hosts")}>
      {model.hosts.status === "error"
        ? <LoadError error={model.hosts.error} kind={model.hosts.kind} retry={model.hosts.retry} size="sm" title={t("home.hosts")} verb={t("home.hosts")} />
        : (
          <TrackList
            arrivals={freshHosts}
            empty={<Empty icon="dns" size="sm" title={t("app.nothingOnline")} />}
            label={t("home.hosts")}
            expected={model.hostCount}
            loading={model.hosts.status === "loading"}
            preview={{ href: "#/worlds" }}
            rowKey={(row) => row.id}
            rows={model.hosts.status === "ready" ? model.hosts.value : []}
            tracks={[
              // The whole row opens the host's own view, its first world's Metrics tab with the full charts.
              // One line a row (owner rule). The shared host belongs to no game, so it takes the host icon in the mark's box.
              { id: "host", header: t("home.host"), width: "minmax(160px, 1fr)", compactWidth: "minmax(0, 1fr)", kind: "stack", lines: 1, render: (row) => <TrackTitle href={row.href} title={row.shared ? <WorldName icon="dns" label={t("home.sharedHost")} name={row.name} /> : <WorldName game={row.world.game} name={row.name} />} /> },
              // The instance type, with access.manage only; a track blank in every row is not drawn.
              { id: "shape", header: t("common.instanceType"), width: "auto", kind: "optional", blank: (row) => row.shape === null, render: (row) => <span className="c-mono">{row.shape}</span> },
              // On a phone the count drops, so the host's name keeps its line (Cosmo, pass 1).
              { id: "worlds", header: t("common.worlds"), width: "80px", kind: "optional", render: (row) => <Tick value={row.worlds} /> },
              { id: "cpu", header: t("metrics.cpu"), width: "auto", placeholder: <MeterSkeleton />, render: (row) => <Meter label={t("metrics.cpu")} peak={row.cpu.peak} trend={trendOf(row, "cpu")} value={row.cpu.value} /> },
              { id: "memory", header: t("metrics.memory"), width: "auto", kind: "optional", placeholder: <MeterSkeleton />, render: (row) => <Meter label={t("metrics.memory")} peak={row.memory.peak} trend={trendOf(row, "memory")} value={row.memory.value} /> },
            ]}
          />
        )}
    </Card>
  );
  const attention = model.attention && <NeedsAttention attention={model.attention} />;
  const notifications = (
    <Card body="flush" count={countOf(model.notifications, (rows) => rows.length)} title={t("inbox.title")}>
      {model.notifications.status === "error"
        ? <LoadError error={model.notifications.error} kind={model.notifications.kind} retry={model.notifications.retry} size="sm" title={t("inbox.couldNotLoad")} verb={t("inbox.title")} />
        : <TrackList arrivals={freshNotes} empty={<Empty icon="notifications" size="sm" title={t("inbox.empty")} />} header={false} label={t("inbox.title")} loading={model.notifications.status === "loading"} preview={model.openInbox ? { action: model.openInbox } : undefined} rowKey={(row) => row.id} rows={model.notifications.status === "ready" ? model.notifications.value : []} tracks={inboxTracks} />}
    </Card>
  );
  const games = model.games && (
    <Card body="flush" count={model.games.length} title={t("home.worldsByGame")}>
      <TrackList
        label={t("home.worldsByGame")}
        loading={loading}
        preview={{ href: "#/worlds" }}
        rowKey={(row) => row.game.id}
        rows={model.games}
        tracks={[
          // The whole row opens the game's home (owner rule: a row that leads somewhere is clickable across it).
          { id: "game", header: t("common.game"), width: "minmax(160px, 1fr)", kind: "stack", lines: 1, render: (row) => <TrackTitle href={row.href} title={<GameName game={row.game} />} /> },
          // The state names are said once, as the column's key; each row shows marks and counts.
          { id: "states", header: t("common.state"), headerCell: <ByStateKey rows={model.games.flatMap((row) => row.rows)} />, width: "minmax(0, 2fr)", kind: "optional", render: (row) => <ByState compact rows={row.rows} /> },
          { id: "count", header: t("common.worlds"), width: "80px", compactWidth: "auto", kind: "num", render: (row) => <Tick value={row.rows.length} /> },
        ]}
      />
    </Card>
  );
  // The week reads the same inbox as Notifications, so it shows while that list does and leaves with its failure.
  const week = model.notifications.status !== "error" && <LastDays loading={model.notifications.status === "loading"} rows={model.notifications.status === "ready" ? model.notifications.value : []} />;
  // The default layout (ADR-0128) reads in the order the bands had: Running now and Needs attention, the week across,
  // Notifications beside Worlds by game and Hosts, This month across the foot. Notifications, the one list that can grow, takes the
  // free height where the cards stack. Hosts show only while a host runs: Running now already says when nothing does.
  const dashboard = useDashboard({
    identityId: model.identityId ?? "",
    label: t("shell.home"),
    cards: [
      { id: "running", title: t("home.runningNow"), node: running, place: { x: 0, y: 0, w: 7, h: 4 } },
      { id: "attention", title: t("home.needsAttention"), node: attention, place: { x: 7, y: 0, w: 5, h: 4 } },
      { id: "week", title: t("home.lastDays", { count: WEEK_DAYS }), node: week || null, place: { x: 0, y: 4, w: 12, h: 2 } },
      { id: "notifications", title: t("inbox.title"), node: notifications, place: { x: 0, y: 6, w: 4, h: 7 }, grows: true },
      { id: "games", title: t("home.worldsByGame"), node: games, place: { x: 4, y: 6, w: 8, h: 3 } },
      { id: "hosts", title: t("home.hosts"), node: hosts && model.hostCount > 0 ? hosts : null, place: { x: 4, y: 9, w: 8, h: 4 } },
      // The figures and their chart need the width of two cells and the height of the chart.
      { id: "thisMonth", title: t("home.thisMonth"), node: model.thisMonth ? <ThisMonth spend={model.thisMonth} /> : null, place: { x: 0, y: 13, w: 12, h: 6 }, minW: 8, minH: 5, block: true },
    ],
  });
  return (
    <Page>
      <PageHeader actions={dashboard.actions} title={t("shell.home")} />
      {dashboard.body}
    </Page>
  );
}

const WEEK_DAYS = 7;

/**
 * The last seven days of the inbox as a strip, today last: a bar for each entry in its game's tint, so a week of
 * play reads at a glance. A still band, the same height loading, empty and full.
 */
export function LastDays({ rows, loading = false, now = Date.now() }: Readonly<{ rows: readonly InboxRow[]; loading?: boolean; now?: number }>) {
  const week = weekOf(rows, now, WEEK_DAYS);
  const days: Day[] = week.map((day) => {
    const { name, full } = formatDay(day.start);
    return {
      id: String(day.start),
      name,
      label: t("home.dayCount", { date: full, count: day.rows.length }),
      today: day.today,
      marks: day.rows.map((row) => ({ id: row.id, tint: gameTint(row.game?.presentation.tint ?? null), kind: row.status.kind, tip: row.text })),
    };
  });
  return (
    <Card body="flush" count={loading ? null : week.reduce((sum, day) => sum + day.rows.length, 0)} title={t("home.lastDays", { count: WEEK_DAYS })}>
      <DayStrip days={days} label={t("home.lastDays", { count: WEEK_DAYS })} loading={loading} />
    </Card>
  );
}

export function NeedsAttention({ attention }: Readonly<{ attention: NonNullable<RootHomeModel["attention"]> }>) {
  return (
    <Card body="flush" count={countOf(attention, (rows) => rows.length)} title={t("home.needsAttention")}>
      {attention.status === "error" && <LoadError error={attention.error} kind={attention.kind} retry={attention.retry} size="sm" title={t("common.requestsCouldNotLoaded")} verb={t("common.readRequests")} />}
      {attention.status !== "error" && (
        <TrackList
          arrivals
          empty={<Empty icon="done_all" size="sm" title={t("home.nothingNeedsAttention")} />}
          least={attention.status === "loading" ? attention.least : undefined}
          label={t("home.needsAttention")}
          loading={attention.status === "loading"}
          rowKey={(row) => row.id}
          rows={attention.status === "ready" ? attention.value : []}
          tracks={[
            // The whole row opens where it is dealt with. Its one mark is the game's, before the subject (owner rule);
            // the reason says what is wrong in words, in its state's tone, and is the second line on a phone.
            { id: "subject", header: t("common.item"), width: "minmax(0, 1fr)", kind: "stack", lines: 1, compactLine: true, render: (row) => <TrackTitle compactLine={<Reason row={row} />} href={row.href} title={row.game ? <WorldName game={row.game} name={row.subject} /> : <WorldName icon="group" label={t("common.accessRequests")} name={row.subject} />} /> },
            { id: "reason", header: t("home.reason"), width: "minmax(0, 1.4fr)", kind: "optional", render: (row) => <Reason row={row} /> },
            { id: "act", header: t("common.action"), width: "auto", kind: "end", control: true, quietHeader: true, blank: (row) => row.action === null, render: (row) => row.action && <ActionButton action={row.action} size="sm" /> },
          ]}
        />
      )}
    </Card>
  );
}

/** Why a Needs attention row is there, in words, toned where it warns. */
function Reason({ row }: Readonly<{ row: AttentionRow }>) {
  return <span className={cx("c-track-words", wordTone(row.status.kind))}>{row.reason}</span>;
}

/**
 * A host's last 6 hours of one series, in percent, for its row's sparkline: only its current session, so a fleet
 * world's earlier session on another host is not drawn as this host's load. Empty when it reported nothing, so the
 * column keeps one meter variant.
 */
export function trendOf(host: HostRow, id: "cpu" | "memory"): readonly (number | null)[] {
  const since = host.world.launchedAt ? Date.parse(host.world.launchedAt) : null;
  const points = host.metrics?.series.find((series) => series.id === id)?.points ?? [];
  return points.map((point) => since !== null && Date.parse(point.at) < since ? null : point.value);
}
