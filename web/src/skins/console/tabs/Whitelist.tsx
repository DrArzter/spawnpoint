import type { FormEvent } from "react";

import type { WhitelistModel } from "../../../core/models";
import { cx } from "../../../lib/cx";
import { ActionButton } from "../ui/ActionButton";
import { Avatar } from "../ui/Avatar";
import { Card, countOf } from "../ui/Card";
import { shortDateTime } from "../ui/DetailList";
import { Empty, LoadError } from "../ui/Empty";
import { FieldAction, TextInput } from "../ui/Fields";
import { Grid } from "../ui/Grid";
import { Skeleton, SkeletonGroup } from "../ui/Skeleton";
import { useSkeletonRows } from "../ui/rows";
import { ARRIVED, useArrivals } from "../ui/Tick";
import { Grow } from "../ui/Page";
import { t } from "../../../i18n";

export function WhitelistTab({ model }: Readonly<{ model: WhitelistModel }>) {
  const list = model.list;
  const ready = list.status === "ready" ? list.value : null;
  const fresh = useArrivals(ready?.rows.map((row) => row.name) ?? []);
  const loading = list.status === "loading";
  // The snapshot's count, when it gives one, draws exactly the rows the list holds; none means the empty state.
  const placeholders = useSkeletonRows(t("common.whitelist"), ready?.rows.length ?? 0, loading, { exact: model.expected });
  const emptyKnown = loading && model.expected === 0;
  const changed = ready?.updatedAt ? [t("whitelist.changedValue", { value: shortDateTime(ready.updatedAt) ?? "" }), ready.updatedBy ? t("common.byUpdatedBy", { updatedBy: ready.updatedBy }) : null].filter(Boolean).join(" ") : undefined;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!model.add.disabled && !model.add.busy) model.add.run();
  };
  const form = (
    <FieldAction className="c-wl-form" onSubmit={submit} size="sm">
      <TextInput
        aria-invalid={model.draftError ? true : undefined}
        aria-label={t("whitelist.playerName")}
        autoComplete="off"
        data-tip={model.draftError ?? undefined}
        mono
        onChange={(event) => model.setDraft(event.target.value)}
        placeholder={t("whitelist.playerName")}
        value={model.draft}
      />
      <ActionButton action={model.add} size="sm" />
    </FieldAction>
  );
  return (
    <Grow>
    <Card actions={form} body="flush" count={loading && model.expected !== undefined ? model.expected : countOf(list, (value) => value.rows.length)} title={t("common.whitelist")} titleTip={changed}>
      {list.status === "error" && <LoadError error={list.error} kind={list.kind} retry={list.retry} title={t("whitelist.whitelistCouldNotLoaded")} verb={t("whitelist.readWhitelist")} />}
      {loading && !emptyKnown && (
        <SkeletonGroup>
          <Grid kind="name">
            {Array.from({ length: placeholders }, (_, cell) => (
              <div className="c-wl-name" key={cell}><Skeleton height={30} width={30} /><span className="c-mono"><Skeleton text width="45%" /></span><Skeleton height="var(--c-ctl-sm)" width="var(--c-ctl-sm)" /></div>
            ))}
          </Grid>
        </SkeletonGroup>
      )}
      {(emptyKnown || ready?.rows.length === 0) && <Empty icon="verified_user" title={ready?.managed === false ? t("whitelist.noNames") : t("whitelist.nobodyCanJoin")} />}
      {ready && ready.rows.length > 0 && (
        <Grid kind="name" label={t("common.players")}>
          {ready.rows.map((row) => (
            <div className={cx("c-wl-name", fresh.has(row.name) && ARRIVED)} key={row.name}>
              <Avatar name={row.name} size="sm" />
              <span className="c-mono" data-cut={row.name}>{row.name}</span>
              <ActionButton action={{ ...row.remove, label: t("whitelist.removeName", { name: row.name }) }} iconOnly size="sm" />
            </div>
          ))}
        </Grid>
      )}
    </Card>
    </Grow>
  );
}
