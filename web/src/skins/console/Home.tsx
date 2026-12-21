import { Fragment } from "react";

import type { Action } from "../../core/actions";
import type { WorldRow, WorldsModel } from "../../core/models";
import { CONSOLE_HOME_HASH, routeHash } from "../../routing";
import { BuildState } from "./BuildState";
import { HostingChip, Players, Uptime, statesOf } from "./WorldFacts";
import { ActionButton, LinkButton } from "./ui/ActionButton";
import { Address } from "./ui/Address";
import { Banner } from "./ui/Banner";
import { Card } from "./ui/Card";
import { Empty, GamesEmpty, LoadError } from "./ui/Empty";
import { RunningTime } from "./ui/Flashbar";
import { GameGlyph } from "./ui/GameGlyph";
import { Grid } from "./ui/Grid";
import { Notices } from "./ui/Notice";
import { Grow, Page } from "./ui/Page";
import { PageHeader } from "./ui/PageHeader";
import { rowWork } from "./ui/RowProgress";
import { Skeleton } from "./ui/Skeleton";
import { Status, StatusMark, statusTone } from "./ui/Status";
import { Tick } from "./ui/Tick";
import { TrackList, TrackTitle } from "./ui/TrackList";
import { t } from "../../i18n";
import { noteTip } from "../../components/ui/Tooltip";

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
      <Page>
        {header}
        <Grow>
          <Card label={t("common.games")}>
            <GamesEmpty refresh={model.refresh} unavailable={model.unavailable} />
          </Card>
        </Grow>
      </Page>
    );
  }
  if (model.status === "error" && model.rows.length === 0) {
    return (
      <Page>
        {header}
        <Grow><Card label={t("common.worlds")}><LoadError error={model.error} kind={model.errorKind} retry={model.refresh} title={t("common.worldsCouldNotLoaded")} verb={t("common.viewWorlds")} /></Card></Grow>
      </Page>
    );
  }
  if (empty) {
    return (
      <Page>
        {header}
        <Notices notices={model.notices} />
        <Grow><Card label={t("common.worlds")}><Empty action={model.createWorld} game={game} icon="public" title={t("common.noWorlds")} /></Card></Grow>
      </Page>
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
  const operationsCard = (
    <Card body="flush" count={operations.length} title={t("common.operations")}>
      <TrackList
        arrivals
        empty={<Empty icon="done_all" size="sm" title={t("app.noOperationsRunning")} />}
        label={t("common.operations")}
        progress={(row) => rowWork(row.operation)}
        rowKey={(row) => row.operation.id}
        rows={operations}
        tracks={[
          { id: "operation", header: t("common.operation"), width: "minmax(0, 1fr)", kind: "stack", render: (row) => <TrackTitle href={row.href} line={<span className="c-mono">{row.operation.id}</span>} title={`${row.label} · ${row.worldName}`} /> },
          { id: "running", header: t("common.running2"), width: "auto", kind: "num", render: (row) => <RunningTime expectation={row.operation} since={row.operation.startedAt} /> },
        ]}
      />
    </Card>
  );
  const buildsCard = (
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
  );
  return (
    <Page>
      {header}
      <Notices notices={model.notices} />
      {/* Bands (R14): each as tall as its content; the last one is the page's Grow. */}
      {/* Worlds by state is the panel's first band, as tall as its bar (owner note 1): the game's banner. */}
      <Grid kind="band">
        {game
          ? (
            <Banner
              figures={[
                { id: "worlds", label: t("common.worlds"), value: loading && model.rows.length === 0 ? <Skeleton inline width="2ch" /> : <Tick value={model.rows.length} /> },
                // Each state is a figure of its own, its key the bar's fill; the cell opens the list at that state.
                ...statesOf(model.rows).map(({ status, count }) => ({
                  id: status.label,
                  label: <><i aria-hidden="true" className={`c-bystate-seg c-banner-key c-bystate-${status.kind}`} />{status.label}</>,
                  value: <Tick value={count} />,
                  href: list,
                  onClick: () => onState(status.label),
                })),
              ]}
              foot={<div className="c-bystate-bar">{statesOf(model.rows).map((state) => <Segment key={state.status.label} state={state} />)}</div>}
              game={game}
              label={t("app.worldsByState")}
              live={online.length > 0}
            />
          )
          : (
            <Card count={model.rows.length} title={t("app.worldsByState")}>
              <ByState list={list} onState={onState} rows={model.rows} />
            </Card>
          )}
      </Grid>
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
                  preview={{ href: list }}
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
                { id: "act", header: t("common.action"), width: "auto", kind: "end", control: true, quietHeader: true, render: ({ row, verb }) => <ActionButton action={verb} reasonOf={row.status.reason ? `start-why-${row.world.id}` : undefined} size="sm" /> },
              ]}
            />
        </Card>
      </Grid>
      {bands.map((band, index) => {
        const grid = (
        <Grid key={band.join()} kind="band">
          {band.map((card) => <Fragment key={card}>{card === "operations" ? operationsCard : buildsCard}</Fragment>)}
        </Grid>
        );
        return index === bands.length - 1 ? <Grow key={band.join()}>{grid}</Grow> : grid;
      })}
    </Page>
  );
}

export type HomeBandCard = "operations" | "builds";

/** The game home's bands under the lists, for the cards this role and game have, each card a band of its own. */
export function homeBands(shown: Readonly<{ builds: boolean }>): readonly (readonly HomeBandCard[])[] {
  // Release builds is a still list (one row a preset), a band at its content; Operations can grow, so it is the last
  // band, the page's Grow, alone (a Grow holds only blocks that can grow).
  return [...(shown.builds ? [["builds" as const]] : []), ["operations" as const]];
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
  return <span aria-label={said} className={`c-bystate-seg c-bystate-${status.kind}`} role="img" style={{ flexGrow: count }} {...noteTip(said)} />;
}

export function ByState(props: Readonly<{ rows: readonly WorldRow[] } & ({ compact: true } | { compact?: false; list: string; onState: (label: string) => void })>) {
  const states = statesOf(props.rows);
  if (props.compact) {
    return (
      <span className="c-bystate c-bystate-compact">
        <span className="c-bystate-bar">{states.map((state) => <Segment key={state.status.label} state={state} />)}</span>
        {/* Each count stands beside its state's own mark, its word the tooltip, so a reader tells them apart. */}
        <span className="c-bystate-counts">{states.map(({ status, count }) => <span aria-label={`${count} ${status.label}`} className={`c-bystate-count c-tone-${statusTone(status.kind)}`} key={status.label} role="img" {...noteTip(status.label)}><StatusMark kind={status.kind} /><b>{count}</b></span>)}</span>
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
