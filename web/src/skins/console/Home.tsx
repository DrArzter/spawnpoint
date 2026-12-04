import { Fragment } from "react";

import type { Action } from "../../core/actions";
import type { RequestSummary, WorldRow, WorldsModel } from "../../core/models";
import { CONSOLE_HOME_HASH, routeHash } from "../../routing";
import { BuildState } from "./BuildState";
import { HostingChip, Players, Uptime, statesOf } from "./WorldFacts";
import { Decision } from "./ui/Decision";
import { ActionButton, LinkButton } from "./ui/ActionButton";
import { Address } from "./ui/Address";
import { Ago } from "./ui/Ago";
import { Card } from "./ui/Card";
import { Empty, GamesEmpty, LoadError } from "./ui/Empty";
import { RunningTime } from "./ui/Flashbar";
import { GameGlyph } from "./ui/GameGlyph";
import { Grid } from "./ui/Grid";
import { Notices } from "./ui/Notice";
import { PageHeader } from "./ui/PageHeader";
import { Person } from "./ui/Person";
import { Status, StatusMark, statusTone } from "./ui/Status";
import { Tick } from "./ui/Tick";
import { TrackList, TrackTitle } from "./ui/TrackList";
import { providerIcon } from "./providers";
import { t } from "../../i18n";

/** A refresh drawn as an icon needs one even when the model gave it none. */
export function withIcon(action: Action, icon: Action["icon"]): Action {
  return action.icon ? action : { ...action, icon };
}

/**
 * The game home (spec §6.1): what runs, what can start, what is under way,
 * builds, requests and the worlds by state. Every card is a list on shared
 * tracks with its title at the start and its link at the end edge.
 */
export function Home({ model, onState }: Readonly<{ model: WorldsModel; /** Opens the list filtered by one state. */ onState: (label: string) => void }>) {
  const game = model.game;
  const list = model.views?.list ?? "#/worlds";
  const empty = model.status === "ready" && model.rows.length === 0;
  const header = (
    <PageHeader
      actions={<>
        <LinkButton href={list} icon="table_rows" label={t("app.allWorlds")} />
        {model.createWorld && !empty && <ActionButton action={model.createWorld} variant="primary" />}
      </>}
      lead={game && <GameGlyph game={game} size="lg" />}
      title={game?.displayName ?? t("shell.home")}
      trail={game ? [{ label: t("shell.home"), href: CONSOLE_HOME_HASH }] : undefined}
    />
  );
  if (model.unavailable) {
    return (
      <div className="c-page">
        {header}
        <Card fill label={t("common.games")}>
          <GamesEmpty refresh={model.refresh} unavailable={model.unavailable} />
        </Card>
      </div>
    );
  }
  if (model.status === "error" && model.rows.length === 0) {
    return (
      <div className="c-page">
        {header}
        <Card fill label={t("common.worlds")}><LoadError error={model.error} kind={model.errorKind} retry={model.refresh} title={t("common.worldsCouldNotLoaded")} verb={t("common.viewWorlds")} /></Card>
      </div>
    );
  }
  if (empty) {
    return (
      <div className="c-page">
        {header}
        <Notices notices={model.notices} />
        <Card fill label={t("common.worlds")}><Empty action={model.createWorld} icon="public" title={t("common.noWorlds")} /></Card>
      </div>
    );
  }
  const loading = model.status === "loading";
  const online = model.rows.filter((row) => row.status.kind === "ok");
  const startable = model.rows.flatMap((row) => {
    const verb = row.sessionAction?.();
    return verb?.id === "session.start" ? [{ row, verb }] : [];
  });
  const operations = model.operations ?? [];
  const builds = model.builds ?? [];
  const known = online.filter((row) => row.players !== null && row.players !== undefined);
  const players = known.reduce((sum, row) => sum + (row.players ?? 0), 0);
  const releases = routeHash({ page: "releases", accessTab: "users", gameId: game?.id ?? null, worldId: null });
  const bands = homeBands({ builds: builds.length > 0 });
  return (
    <div className="c-page">
      {header}
      <Notices notices={model.notices} />
      {/* One ruled panel of bands (R14): each as tall as its content; only the band with the list that can grow takes the free height. */}
      <Grid fill kind="stack">
        {/* Worlds by state is the panel's first band, as tall as its bar (owner note 1). */}
        <Grid kind="band">
          <Card count={model.rows.length} title={t("app.worldsByState")}>
            <ByState list={list} onState={onState} rows={model.rows} />
          </Card>
        </Grid>
        {/* Bands (R14): each as tall as its content; the last takes what height is left, only when the page does not already scroll. */}
        <Grid kind="band">
            <Card
              body="flush"
              count={online.length}
              meta={known.length > 0 && <><Tick value={players} /> {t("common.playersWord", { count: players })}</>}
              title={t("app.onlineNow")}
              titleHref={list}
            >
              <TrackList
                  arrivals
                  empty={<Empty icon="bedtime" size="sm" title={t("app.nothingOnline")} />}
                  label={t("app.onlineNow")}
                  loading={loading}
                  rowKey={(row) => row.world.id}
                  rows={online}
                  tracks={[
                    { id: "world", header: t("common.world"), width: "minmax(180px, 1fr)", compactWidth: "minmax(0, 1fr)", kind: "stack", render: (row) => (
                      // Under 1024px the Address track drops; the address and its copy take a third line of their own (spec §6.1).
                      <span className="c-home-world">
                        <TrackTitle href={row.href} line={<><HostingChip row={row} /><span className="c-mono">{row.releaseSummary}</span></>} title={row.world.displayName} />
                        {row.address && <span className="c-home-world-address"><Address address={row.address} copy /></span>}
                      </span>
                    ) },
                    { id: "uptime", header: t("common.uptime"), width: "110px", kind: "optional", render: (row) => <Uptime since={row.launchedAt} /> },
                    { id: "address", header: t("common.address"), width: "minmax(260px, 1.6fr)", kind: "optional", render: (row) => row.address ? <Address address={row.address} copy /> : <span className="c-faint">{row.addressAbsent}</span> },
                    { id: "players", header: t("common.players"), width: "80px", compactWidth: "auto", kind: "num", render: (row) => <Players count={row.players} /> },
                  ]}
              />
            </Card>
          <Card body="flush" count={startable.length} title={t("app.startWorld")}>
            <TrackList
                empty={<Empty icon="check" size="sm" title={t("app.everyWorldRunning")} />}
                label={t("app.startWorld")}
                loading={loading}
                rowKey={({ row }) => row.world.id}
                rows={startable}
                tracks={[
                  { id: "world", header: t("common.world"), width: "minmax(0, 1fr)", kind: "stack", render: ({ row }) => <TrackTitle href={row.href} line={<HostingChip row={row} />} title={row.world.displayName} /> },
                  { id: "state", header: t("common.state"), width: "auto", render: ({ row }) => <Status reasonId={`start-why-${row.world.id}`} status={row.status} /> },
                  { id: "act", header: t("common.action"), width: "auto", kind: "end", quietHeader: true, render: ({ row, verb }) => <ActionButton action={verb} reasonOf={row.status.reason ? `start-why-${row.world.id}` : undefined} size="sm" /> },
                ]}
              />
          </Card>
        </Grid>
        {bands.map((band, index) => (
          <Grid fill={index === bands.length - 1} key={band.join()} kind="band">
            {band.map((card) => card === "operations" ? <Fragment key={card}>
          <Card body="flush" count={operations.length} title={t("common.operations")}>
            <TrackList
              arrivals
              empty={<Empty icon="done_all" size="sm" title={t("app.noOperationsRunning")} />}
              label={t("common.operations")}
              rowKey={(row) => row.operation.id}
              rows={operations}
              tracks={[
                { id: "operation", header: t("common.operation"), width: "minmax(0, 1fr)", kind: "stack", render: (row) => <TrackTitle href={row.href} line={<span className="c-mono">{row.operation.id}</span>} title={`${row.label} · ${row.worldName}`} /> },
                { id: "running", header: t("common.running2"), width: "auto", kind: "num", render: (row) => <RunningTime expectation={row.operation} since={row.operation.startedAt} /> },
              ]}
            />
          </Card>
            </Fragment> : card === "builds" ? <Fragment key={card}>
              <Card body="flush" title={t("app.releaseBuilds")} titleHref={releases}>
                <TrackList
                  label={t("app.releaseBuilds")}
                  rowKey={(row) => row.preset.id}
                  rows={builds}
                  tracks={[
                    { id: "preset", header: t("common.preset"), width: "minmax(0, 1.2fr)", compactWidth: "minmax(0, 1fr)", kind: "stack", render: (row) => <TrackTitle compactLine={row.preset.latestRelease ?? undefined} href={releases} title={row.preset.displayName} /> },
                    { id: "latest", header: t("common.latestRelease"), width: "minmax(0, 1fr)", kind: "optional", render: (row) => row.preset.latestRelease ? <span className="c-mono">{row.preset.latestRelease}</span> : <span className="c-faint">—</span> },
                    { id: "build", header: t("common.build"), width: "auto", kind: "end", render: (row) => <BuildState row={row} /> },
                  ]}
                />
              </Card>
            </Fragment> : null)}
          </Grid>
        ))}
      </Grid>
    </div>
  );
}

export type HomeBandCard = "operations" | "builds";

/**
 * The game home's bands under the lists, for the cards this role and game have: two cards to a band, and a card
 * left alone takes its band's whole row (Grid kind="band"), so no row leaves a hole.
 */
export function homeBands(shown: Readonly<{ builds: boolean }>): readonly (readonly HomeBandCard[])[] {
  const cards: HomeBandCard[] = ["operations", ...(shown.builds ? ["builds" as const] : [])];
  const bands: HomeBandCard[][] = [];
  for (let at = 0; at < cards.length; at += 2) bands.push(cards.slice(at, at + 2));
  return bands;
}

/** The game's worlds by state: one stacked bar and a legend spread across the row, each entry opening the list filtered by it. */
/** The worlds by state. `compact` is the table-row form: a bar of one fixed width and its keys and counts on the same line. */
/** The key to compact state bars, said once in their column's header: each state's mark and its name, on one line. */
export function ByStateKey({ rows }: Readonly<{ rows: readonly WorldRow[] }>) {
  return (
    <span aria-hidden="true" className="c-bystate-key">
      {statesOf(rows).map(({ status }) => <span className={`c-bystate-keyitem c-tone-${statusTone(status.kind)}`} key={status.label}><StatusMark kind={status.kind} />{status.label}</span>)}
    </span>
  );
}

/**
 * One segment of a state bar: its own tooltip, anchored over it, and its own spoken text, its state and its count
 * ("Online 1"); a keyboard reaches each segment (owner rule).
 */
function Segment({ state: { status, count } }: Readonly<{ state: Readonly<{ status: Readonly<{ kind: string; label: string }>; count: number }> }>) {
  const said = `${status.label} ${count}`;
  return <span aria-label={said} className={`c-bystate-seg c-bystate-${status.kind}`} data-tip={said} role="img" style={{ flexGrow: count }} tabIndex={0 /* NOSONAR focusable tooltip trigger */} />;
}

export function ByState(props: Readonly<{ rows: readonly WorldRow[] } & ({ compact: true } | { compact?: false; list: string; onState: (label: string) => void })>) {
  const states = statesOf(props.rows);
  if (props.compact) {
    return (
      <span className="c-bystate c-bystate-compact">
        <span className="c-bystate-bar">{states.map((state) => <Segment key={state.status.label} state={state} />)}</span>
        {/* Each count stands beside its state's own mark, its word the tooltip, so a reader tells them apart. */}
        <span className="c-bystate-counts">{states.map(({ status, count }) => <span aria-label={`${count} ${status.label}`} className={`c-bystate-count c-tone-${statusTone(status.kind)}`} data-tip={status.label} key={status.label} role="img" tabIndex={0 /* NOSONAR focusable tooltip trigger */}><StatusMark kind={status.kind} /><b>{count}</b></span>)}</span>
      </span>
    );
  }
  const { list, onState } = props;
  return (
    <div className="c-bystate">
      <div className="c-bystate-bar">{states.map((state) => <Segment key={state.status.label} state={state} />)}</div>
      <div className="c-bystate-legend">
        {states.map(({ status, count }) => (
          <a href={list} key={status.label} onClick={() => onState(status.label)}>
            {/* The key wears its segment's fill, so it reads like the bar. */}
            <i aria-hidden="true" className={`c-bystate-seg c-bystate-key c-bystate-${status.kind}`} />
            <span>{status.label}</span>
            <b>{count}</b>
          </a>
        ))}
      </div>
    </div>
  );
}
