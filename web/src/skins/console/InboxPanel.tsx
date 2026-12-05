import type { InboxModel, InboxRow } from "../../core/models";
import { cx } from "../../lib/cx";
import { Ago } from "./ui/Ago";
import { Card } from "./ui/Card";
import { Empty, LoadError } from "./ui/Empty";
import { WorldName } from "./ui/GameGlyph";
import { wordTone } from "./ui/Status";
import { SidePanel } from "./ui/SidePanel";
import { TrackList, TrackTitle, type Track } from "./ui/TrackList";
import { t } from "../../i18n";

export const inboxTracks: readonly Track<InboxRow>[] = [
  // An entry about a world leads with its game's mark, the row's one mark (owner rule); the severity is the words'
  // tone, and its name is said to a screen reader.
  { id: "notification", header: t("inbox.notification"), width: "minmax(0, 1fr)", kind: "stack", render: (row) => {
    const words = <span className={cx("c-track-words", wordTone(row.status.kind))}><span className="c-sr">{row.status.label}: </span>{row.text}</span>;
    return <TrackTitle action={row.open ?? undefined} line={<Ago at={row.at} />} title={row.game ? <WorldName game={row.game} name={words} /> : words} />;
  } },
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
 * opened, then the rest. An entry about a world opens that world.
 */
export function InboxPanel({ model }: Readonly<{ model: InboxModel }>) {
  const rows = model.rows;
  return (
    <SidePanel cancel={model.close} title={t("inbox.title")}>
      <div className="c-inbox">
        {rows.status === "loading" && <Section loading rows={[]} title={t("inbox.title")} />}
        {rows.status === "error" && <LoadError error={rows.error} kind={rows.kind} retry={rows.retry} title={t("inbox.couldNotLoad")} verb={t("inbox.title")} />}
        {rows.status === "ready" && rows.value.fresh.length === 0 && rows.value.earlier.length === 0 && <Empty icon="notifications" title={t("inbox.empty")} />}
        {rows.status === "ready" && rows.value.fresh.length > 0 && <Section rows={rows.value.fresh} title={t("inbox.fresh")} />}
        {rows.status === "ready" && rows.value.earlier.length > 0 && <Section rows={rows.value.earlier} title={t("inbox.earlier")} />}
      </div>
    </SidePanel>
  );
}
