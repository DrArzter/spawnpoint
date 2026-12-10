import type { InboxModel, InboxRow } from "../../core/models";
import { AlarmDetail, asTitle } from "./AlarmPanel";
import type { IconName } from "../../icons";
import { cx } from "../../lib/cx";
import { Ago } from "./ui/Ago";
import { Card } from "./ui/Card";
import { Empty, LoadError } from "./ui/Empty";
import { WorldName } from "./ui/GameGlyph";
import { wordTone } from "./ui/Status";
import { SidePanel } from "./ui/SidePanel";
import { TrackList, TrackTitle, type Track } from "./ui/TrackList";
import { t } from "../../i18n";

// The mark of an entry about no world, by its topic, so every row leads with one mark on one edge (owner rule).
function topicMark(topic: string): Readonly<{ icon: IconName; label: string }> {
  const area = topic.split(".")[0];
  if (area === "releases") return { icon: "inventory", label: t("common.releases") };
  if (area === "access") return { icon: "group", label: t("common.access") };
  if (area === "costs") return { icon: "receipt", label: t("inbox.topicCosts") };
  if (area === "alarms") return { icon: "monitoring", label: t("inbox.topicAlarms") };
  if (area === "worlds") return { icon: "public", label: t("common.worlds") };
  return { icon: "notifications", label: t("inbox.title") };
}

export const inboxTracks: readonly Track<InboxRow>[] = [
  // One line a row (owner rule): the game's mark, or the topic's, before the words; the time in its own track. The
  // severity is the words' tone, and its name is said to a screen reader.
  { id: "notification", header: t("inbox.notification"), width: "minmax(0, 1fr)", kind: "stack", lines: 1, render: (row) => {
    const words = <span className={cx("c-track-words", wordTone(row.status.kind))}><span className="c-sr">{row.status.label}: </span>{row.text}</span>;
    const mark = topicMark(row.topic);
    return <TrackTitle action={row.open ?? undefined} title={row.game ? <WorldName game={row.game} name={words} tip={row.text} /> : <WorldName icon={mark.icon} label={mark.label} name={words} tip={row.text} />} />;
  } },
  { id: "at", header: t("common.time"), width: "auto", kind: "end", render: (row) => <Ago at={row.at} /> },
];

function Section({ title, rows, loading = false }: Readonly<{ title: string; rows: readonly InboxRow[]; loading?: boolean }>) {
  return (
    <Card body="flush" count={loading ? undefined : rows.length} loading={loading} title={loading ? undefined : title}>
      <TrackList header={false} label={title} loading={loading} rowKey={(row) => row.id} rows={rows} tracks={inboxTracks} />
    </Card>
  );
}

/**
 * The notification inbox (ADR-0113), over any page: what was new when it
 * opened, then the rest. An entry about a world opens that world; an alarm
 * opens in this same drawer, in place of the list, with the way back.
 */
export function InboxPanel({ model }: Readonly<{ model: InboxModel }>) {
  const rows = model.rows;
  const alarm = model.alarm;
  return (
    <SidePanel cancel={model.close} title={alarm ? asTitle(alarm.problem) : t("inbox.title")}>
      <div className="c-inbox">
        {alarm && <AlarmDetail alarm={alarm} />}
        {!alarm && rows.status === "loading" && <Section loading rows={[]} title={t("inbox.title")} />}
        {!alarm && rows.status === "error" && <LoadError error={rows.error} kind={rows.kind} retry={rows.retry} title={t("inbox.couldNotLoad")} verb={t("inbox.title")} />}
        {!alarm && rows.status === "ready" && rows.value.fresh.length === 0 && rows.value.earlier.length === 0 && <Empty icon="notifications" title={t("inbox.empty")} />}
        {!alarm && rows.status === "ready" && rows.value.fresh.length > 0 && <Section rows={rows.value.fresh} title={t("inbox.fresh")} />}
        {!alarm && rows.status === "ready" && rows.value.earlier.length > 0 && <Section rows={rows.value.earlier} title={t("inbox.earlier")} />}
      </div>
    </SidePanel>
  );
}
