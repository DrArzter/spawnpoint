import { lifeLine, lifeWords } from "../../../core/life-line";
import type { Detail, DetailKey, WorldModel } from "../../../core/models";
import { useMediaQuery } from "../../../shell/hooks";
import { ActionButton } from "../ui/ActionButton";
import { Card } from "../ui/Card";
import { DetailList } from "../ui/DetailList";
import { Empty, EmptySkeleton, LoadError } from "../ui/Empty";
import { gameTint } from "../ui/GameGlyph";
import { LifeLine } from "../ui/LifeLine";
import { useShownRows } from "../ui/rows";
import { TrackList, TrackTitle } from "../ui/TrackList";
import { RunningTime } from "../ui/Flashbar";
import { Grow } from "../ui/Page";
import { rowWork } from "../ui/RowProgress";
import { OperationProgress } from "../OperationProgress";
import { t } from "../../../i18n";

/** The overflow items the World card draws instead of the header menu. */
export const CARD_ACTIONS: readonly string[] = ["world.settings", "world.game-settings"];

// The header pill shows the state and the top bar the observed time; while the
// hero shows, it holds the players and the uptime, which says what Launched says (R3).
const SHOWN_ELSEWHERE: readonly DetailKey[] = ["session", "observed"];
const IN_HERO: readonly DetailKey[] = ["players", "launched"];

/** The release as it runs now: the promotion notice names the desired one. */
function activeOnly(details: readonly Detail[]): Detail[] {
  return details.map((detail) => detail.value.type === "release" ? { ...detail, value: { ...detail.value, desired: detail.value.active } } : detail);
}

export function DetailsTab({ model }: Readonly<{ model: WorldModel }>) {
  const live = model.glance?.live;
  const hidden = live ? [...SHOWN_ELSEWHERE, ...IN_HERO] : SHOWN_ELSEWHERE;
  const session = model.sessionDetails.filter((detail) => detail.key === undefined || !hidden.includes(detail.key));
  const omit: DetailKey[] = [];
  if (model.availability.kind === "ready") omit.push("availability");
  // The banner holds the address, or the words that stand for it.
  if (model.glance) omit.push("address");
  const settings = model.more.filter((item) => CARD_ACTIONS.includes(item.id));
  // Spec §6.3.1: on a phone the card head keeps its title and shows these as icons, named and tooltipped by their labels.
  const phone = useMediaQuery("(max-width: 759px)");
  // The facts are full-width bands, each as tall as its facts; Activity, a list that grows, is the tab's Grow (R14).
  return (
    <>
      <SessionSlot details={session} live={live} model={model} />
      <Card actions={settings.length > 0 ? settings.map((item) => <ActionButton action={item} iconOnly={phone} key={item.id} size="sm" />) : undefined} body="kv" title={t("common.world")}>
        <DetailList columns="band" details={activeOnly(model.worldDetails)} omit={omit} />
      </Card>
      {model.backupOverview && <BackupCard model={model} overview={model.backupOverview} />}
      <Grow>
      <Card body="flush" count={model.operations.length > 0 ? model.operations.length : undefined} title={t("world.activity")}>
        {model.operations.length === 0 ? <Empty icon="history" size="sm" title={t("app.noOperationsRunning")} /> : (
          <TrackList
            label={t("common.operations")}
            progress={(row) => rowWork(row.operation)}
            rowKey={(row) => row.operation.id}
            rows={model.operations}
            tracks={[
              { id: "operation", header: t("common.operation"), width: "minmax(0, 1fr)", kind: "stack", render: (row) => <TrackTitle line={<span className="c-mono">{row.operation.id}</span>} title={row.label} /> },
              { id: "running", header: t("common.running2"), width: "auto", kind: "num", render: (row) => <RunningTime expectation={row.operation} since={row.operation.startedAt} /> },
            ]}
          />
        )}
      </Card>
      </Grow>
    </>
  );
}

/**
 * The newest backup in a few facts under the world's life line, and the way to all of them. While it loads, the empty state's shape where this
 * world had no backups last time, else the facts' shape.
 */
function BackupCard({ model, overview }: Readonly<{ model: WorldModel; overview: NonNullable<WorldModel["backupOverview"]> }>) {
  const shown = useShownRows(`${t("world.latestBackup")} ${model.world.id}`, overview.status === "ready" ? overview.value.length : 0, overview.status === "loading");
  // The world's life over the facts: every backup on its wipe, so the gap from the newest one to today shows.
  const now = Date.now();
  const inventory = model.backups.inventory;
  const life = lifeLine(model.wipes.map((row) => row.wipe), model.backups.filter === null && inventory.status === "ready" ? inventory.value.entries : [], now);
  return (
    <Card actions={<ActionButton action={model.showBackups} size="sm" />} body="kv" title={t("world.latestBackup")}>
      <LifeLine id={model.world.id} label={lifeWords(life, now)} life={life} tint={gameTint(model.game.presentation.tint)} />
      {overview.status === "loading" && shown === 0 && <EmptySkeleton size="sm" />}
      {overview.status === "loading" && shown !== 0 && <DetailList columns="band" details={[{ label: t("world.stored"), value: { type: "loading" } }, { label: t("common.size"), value: { type: "loading" } }]} />}
      {overview.status === "error" && <LoadError error={overview.error} kind={overview.kind} retry={overview.retry} size="sm" title={t("world.latestBackup")} verb={t("common.backups")} />}
      {overview.status === "ready" && (overview.value.length === 0 ? <Empty icon="cloud_off" size="sm" title={t("backups.noBackups")} /> : <DetailList columns="band" details={overview.value} />)}
    </Card>
  );
}

function SessionSlot({ model, live, details }: Readonly<{ model: WorldModel; live: boolean | undefined; details: readonly Detail[] }>) {
  if (model.progress) return <OperationProgress model={model.progress} />;
  // A world with no session has no session card: the banner stands above the tabs and the header pill says the state.
  if (live === false) return null;
  return details.length > 0 ? <Card body="kv" live={live ? "beat" : undefined} title={t("world.session")}><DetailList columns="band" details={details} /></Card> : null;
}
