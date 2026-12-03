import type { Detail, DetailKey, DetailValue } from "../../../core/models";
import { Icon } from "../../../icons";
import { cx } from "../../../lib/cx";
import type { Instant } from "../../../lib/format";
import { Address } from "./Address";
import { Ago, instantMs } from "./Ago";
import { SourceRef } from "./SourceRef";
import { Chip } from "./Chip";
import { Copy } from "./Copy";
import { Skeleton } from "./Skeleton";
import { Status } from "./Status";
import { intlLocale, t } from "../../../i18n";

const dayTime = new Intl.DateTimeFormat(intlLocale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** `d MMM HH:mm`, or null for an unknown time. */
export function shortDateTime(at: Instant): string | null {
  const time = instantMs(at);
  return Number.isNaN(time) ? null : dayTime.format(time);
}

/** One value of a detail, drawn by its kind. */
export function DetailValueView({ value }: Readonly<{ value: DetailValue }>) {
  switch (value.type) {
    case "text": return <span className={cx(value.wrap ? "c-detail-wrap" : "c-detail-text", value.mono && "c-mono")} title={value.text}>{value.text}</span>;
    case "absent": return <span className="c-faint c-detail-text">{value.text}</span>;
    case "loading": return <span className="c-detail-text"><Skeleton text width="9em" /><span className="c-sr">{t("common.loading")}</span></span>;
    case "status": return <Status status={value.status} />;
    case "number": return <span>{value.value}</span>;
    case "time": {
      const text = shortDateTime(value.at);
      if (text === null) return <span className="c-faint">—</span>;
      return <span className="c-detail-time"><span>{text}</span><span className="c-faint"><Ago at={value.at} /></span></span>;
    }
    case "release":
      if (value.active === null && value.desired === null) return <span className="c-faint">—</span>;
      return (
        <span className="c-detail-release">
          <span className="c-mono">{value.active ?? "—"}</span>
          {value.desired !== null && value.desired !== value.active && <Chip tip={t("common.desiredDesiredRelease", { desiredRelease: value.desired })}>→ {value.desired}</Chip>}
        </span>
      );
    case "address": return <Address address={value.address} />;
    case "preset":
      return (
        <span className="c-detail-preset">
          <span className="c-detail-text">{value.name}</span>
          {value.source && <SourceRef commit={value.source.commit} href={value.source.href} />}
        </span>
      );
  }
}

export type DetailColumns = "four" | "two" | "fit" | "band";
export type DetailSpan = "w2" | "full";

/**
 * The spans of two columns: a fact that would sit alone in its row (before a
 * full-width one, or last) takes the whole row, so no cell is left empty.
 */
export function pairedSpans(details: readonly Detail[], spans: Readonly<Partial<Record<DetailKey, DetailSpan>>>): (DetailSpan | undefined)[] {
  const given = details.map((detail) => (detail.key ? spans[detail.key] : undefined));
  let column = 0;
  return given.map((span, index) => {
    if (span) {
      column = 0;
      return span;
    }
    const next = given[index + 1];
    const alone = column === 0 && (index === given.length - 1 || next === "full" || next === "w2");
    column = alone ? 0 : (column + 1) % 2;
    return alone ? "full" : undefined;
  });
}

/**
 * Key-value facts in equal columns: four (two under 1200px), always two, as
 * many 220px columns as fit, or a band: the facts of a full-width card
 * across its row from 760px (as many 200px columns as fit), two on a phone. A label sits above its value; a hint is a
 * faint line under the value, cut with an ellipsis and whole in its tooltip;
 * an explanation is the tooltip of an info mark.
 */
export function DetailList({ details, columns = "four", omit = [], spans = {}, label }: Readonly<{
  details: readonly Detail[];
  columns?: DetailColumns;
  /** Facts this view shows elsewhere (R3), by key. */
  omit?: readonly DetailKey[];
  /** Wider entries, by key; a label differs by language, so it never names one. */
  spans?: Readonly<Partial<Record<DetailKey, DetailSpan>>>;
  label?: string;
}>) {
  const shown = details.filter((detail) => detail.key === undefined || !omit.includes(detail.key));
  const placed = columns === "two" ? pairedSpans(shown, spans) : shown.map((detail) => (detail.key ? spans[detail.key] : undefined));
  return (
    <dl aria-label={label} className={cx("c-detail", `c-detail-${columns}`)}>
      {shown.map((detail, index) => {
        const span = placed[index];
        return (
          <div className={cx("c-detail-item", span && `c-span-${span}`)} data-layout="pair" key={detail.key ?? detail.label}>
            <dt>
              <span>{detail.label}</span>
              {detail.explain && <span aria-label={detail.explain} className="c-detail-explain" data-tip={detail.explain} role="img" tabIndex={0 /* NOSONAR focusable tooltip trigger */}><Icon name="info" size={15} /></span>}
            </dt>
            <dd>
              <span className="c-detail-value">
                <DetailValueView value={detail.value} />
                {detail.copy && <Copy value={detail.copy} what={detail.label} />}
              </span>
              {(detail.hint || (detail.hintTime !== undefined && detail.hintTime !== null)) && (
                <span className={cx("c-detail-hint", detail.hintAttention && "c-tone-warn")} data-tip={detail.hint} tabIndex={detail.hint ? 0 : undefined /* NOSONAR focusable tooltip trigger */}>
                  {detail.hintAttention && <Icon name="warning" size={15} />}
                  <span className="c-detail-hint-text">
                    {detail.hint}
                    {detail.hint && detail.hintTime !== undefined && detail.hintTime !== null && " "}
                    {detail.hintTime !== undefined && detail.hintTime !== null && <Ago at={detail.hintTime} />}
                  </span>
                </span>
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
