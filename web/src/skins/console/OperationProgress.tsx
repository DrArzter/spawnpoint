import type { OperationProgressModel } from "../../core/models";
import { progressDetails, useSecondClock } from "../../core/operation-progress";
import { Card } from "./ui/Card";
import { DetailList } from "./ui/DetailList";
import { HostLog } from "./ui/HostLog";
import { Status } from "./ui/Status";
import { t } from "../../i18n";

// A cause and its error read across the card, not in one column.
const SPANS = { cause: "w2", "caught-cause": "w2" } as const;

/**
 * The world's running operation, or the one that just failed: its step, how
 * long it has run and what it usually takes, then the cause if it failed. It
 * holds the session's place on the Details tab while it shows. While it runs its head carries no status: the header's
 * status and the hero's rule already say the work; an ended one shows how it ended.
 */
export function OperationProgress({ model }: Readonly<{ model: OperationProgressModel }>) {
  const now = useSecondClock(model.running);
  return (
    <Card actions={model.running ? undefined : <Status status={model.status} />} body="kv" title={model.title}>
      <DetailList columns="two" details={progressDetails(model, now)} label={`${model.title}: ${model.status.label}`} spans={SPANS} />
      {(model.log.length > 0 || (model.running && model.logged)) && <HostLog label={t("common.titleHostLog", { title: model.title })} live={model.running} rows={model.log} />}
    </Card>
  );
}
