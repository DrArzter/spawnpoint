import type { HostMetricSeries, MetricRange } from "../../../api/contract";
import type { MetricScale } from "../../../lib/metrics";
import { Card } from "./Card";
import { shortDateTime } from "./DetailList";
import { Empty } from "./Empty";
import { TimeSeriesChart } from "./TimeSeriesChart";
import { intlLocale, t } from "../../../i18n";

const clock = new Intl.DateTimeFormat(intlLocale(), { hour: "2-digit", minute: "2-digit" });
const day = new Intl.DateTimeFormat(intlLocale(), { day: "numeric", month: "short" });

/** A reading's time: the clock within a day, the date as well over a week. */
export function metricTime(range: MetricRange): (at: string) => string {
  return (at) => range === "7d" ? shortDateTime(at) ?? at : clock.format(Date.parse(at));
}

/** A time label under a chart: the clock within a day, the day alone over a week, so three fit a phone. */
export function metricTimeTick(range: MetricRange): (at: string) => string {
  return (at) => (range === "7d" ? day : clock).format(Date.parse(at));
}

/** A series with its words and its scale, as a chart or a reading draws it. */
export type SeriesView = Readonly<{ series: HostMetricSeries; label: string; scale: MetricScale; time: (at: string) => string }>;

/** One series over the window, in a card: the world's Metrics tab and the root Home's host charts. `title` names the card when the series' label is not enough. */
export function MetricChart({ series, label, scale, range, reveal, time, timeTick, title }: SeriesView & Readonly<{ range: string; reveal: boolean; timeTick: (at: string) => string; title?: string }>) {
  const known = scale.points.some((point) => point.value !== null);
  return (
    <Card title={title ?? label}>
      {known
        ? <TimeSeriesChart aside={scale.share} ceiling={scale.ceiling} format={scale.text} label={label} pendingFrom={series.pendingFrom} points={scale.points} range={range} reveal={reveal} tick={scale.tick} time={time} timeTick={timeTick} />
        : <Empty icon="monitoring" size="sm" title={t("metrics.hostReportedNothingWindow")} />}
    </Card>
  );
}
