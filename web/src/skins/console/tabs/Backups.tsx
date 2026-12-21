import type { BackupEntry } from "../../../api/contract";
import { lifeLine, lifeWords } from "../../../core/life-line";
import type { BackupsModel } from "../../../core/models";
import { formatBytes } from "../../../lib/format";
import { ActionButton } from "../ui/ActionButton";
import { Card, countOf } from "../ui/Card";
import { Copy } from "../ui/Copy";
import { shortDateTime } from "../ui/DetailList";
import { Empty, LoadError } from "../ui/Empty";
import { LifeLine } from "../ui/LifeLine";
import type { Tint } from "../ui/GameGlyph";
import { Segmented } from "../ui/Segmented";
import { Table, type Column } from "../ui/Table";
import { Grow } from "../ui/Page";
import { t } from "../../../i18n";
import { valueTip } from "../../../components/ui/Tooltip";

const ALL = "all";

/** What the inventory leaves out, as one faint line; null when it lists everything. */
export function partialLine(unverified: number, truncated: boolean): string | null {
  const hidden = t("backups.unverifiedNotShown", { count: unverified });
  const parts = [unverified > 0 ? hidden : null, truncated ? t("backups.olderBackupsExist") : null].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : null;
}

export function BackupsTab({ model, worldId, tint }: Readonly<{ model: BackupsModel; worldId: string; tint: Tint | "neutral" }>) {
  const options = [{ value: ALL, label: t("common.all") }, ...model.wipes.map((wipe) => ({ value: wipe.id, label: t("backups.wipeNumber", { number: wipe.number }) }))];
  const filter = model.wipes.length > 0 && (
    <Segmented label={t("common.wipe")} onChange={(value) => model.setFilter(value === ALL ? null : value)} options={options} value={model.filter ?? ALL} />
  );
  return (
    <Grow>
    <Card actions={model.canRead ? filter : undefined} body="flush" count={model.canRead ? countOf(model.inventory, (inventory) => inventory.entries.length) : undefined} title={t("common.backups")}>
      <Body model={model} tint={tint} worldId={worldId} />
    </Card>
    </Grow>
  );
}

function Body({ model, worldId, tint }: Readonly<{ model: BackupsModel; worldId: string; tint: Tint | "neutral" }>) {
  if (!model.canRead) return <Empty icon="lock" title={t("common.roleCannotReadBackups")} />;
  const inventory = model.inventory;
  if (inventory.status === "error") return <LoadError error={inventory.error} kind={inventory.kind} retry={inventory.retry} title={t("backups.backupsCouldNotLoaded")} verb={t("common.readBackups")} />;
  const ready = inventory.status === "ready" ? inventory.value : null;
  // The world's life with a stem for each backup; a chosen wipe stays strong. It stands while the list loads or is empty.
  const now = Date.now();
  const life = lifeLine(model.wipes, ready?.entries ?? [], now);
  const line = <LifeLine chosen={model.filter} id={worldId} label={lifeWords(life, now)} life={life} tint={tint} />;
  if (ready?.entries.length === 0) return <>{line}<Empty icon="cloud_off" title={t("backups.noBackups")} /></>;
  const download = model.download;
  const columns: Column<BackupEntry>[] = [
    { id: "time", header: t("common.time"), kind: "lead", render: (entry) => shortDateTime(entry.storedAt) ?? entry.storedAt },
    ...(model.filter === null ? [{ id: "wipe", header: t("common.wipe"), render: (entry: BackupEntry) => {
      const number = model.wipeNumber(entry.generationId);
      return number === undefined ? <span className="c-faint">—</span> : `#${number}`;
    } }] : []),
    { id: "size", header: t("common.size"), kind: "num", render: (entry) => formatBytes(entry.sizeBytes) },
    { id: "checksum", header: t("backups.checksum"), kind: "wide", render: (entry) => (
      <span className="c-sum">
        <span className="c-mono" {...valueTip(entry.checksum)}>{entry.checksum.slice(0, 12)}</span>
        <Copy value={entry.checksum} what={t("backups.checksum2")} />
      </span>
    ) },
    { id: "actions", header: t("common.actions"), kind: "act", render: (entry) => (
      <>
        <ActionButton action={model.restore(entry)} size="sm" />
        {download && <ActionButton action={download(entry)} size="sm" />}
      </>
    ) },
  ];
  const partial = ready && partialLine(ready.unverified, ready.truncated);
  return (
    <>
      {line}
      <Table columns={columns} label={t("common.backups")} loading={ready === null} rowKey={(entry) => entry.key} rows={ready?.entries ?? []} />
      {partial && <p className="c-line c-faint c-card-foot">{partial}</p>}
    </>
  );
}
