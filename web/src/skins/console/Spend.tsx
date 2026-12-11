import { useEffect, useRef } from "react";

import type { Loading } from "../../core/models";
import { foldSpendRows, money, moneyTick, spendChart, spendDay, spendDetails, spendDetailsLoading, spendIsEmpty, spendRows, type SpendRow } from "../../core/spend";
import type { Spend } from "../../api/contract";
import { Card } from "./ui/Card";
import { DetailList } from "./ui/DetailList";
import { Empty, LoadError } from "./ui/Empty";
import { Grid } from "./ui/Grid";
import { SkeletonGroup } from "./ui/Skeleton";
import { ChartSkeleton, TimeSeriesChart } from "./ui/TimeSeriesChart";
import { TrackList, TrackTitle } from "./ui/TrackList";
import { t } from "../../i18n";

// The charts draw in on the first view in a session (A5), not again when Home is visited a second time.
let drawn = false;

/** The rows the skeleton draws while the services load. */
const SERVICE_SLOTS = 6;

/**
 * The root Home's This month band (ADR-0124): this month's AWS spend for the account. One cell holds the figures and
 * the running total against last month's and the budget; beside it, the services that cost most. From 1200px the
 * figures' cell sets the band's height and the services list shows the whole rows that fit, folding the rest into
 * Other services (`Grid fit`, `TrackList fold`). A failure or an account that has spent nothing leaves the one cell,
 * with its own state.
 */
export function ThisMonth({ spend }: Readonly<{ spend: Loading<Spend> }>) {
  if (spend.status === "error") {
    return <Grid kind="band"><Card body="flush" title={t("home.thisMonth")}><LoadError error={spend.error} kind={spend.kind} retry={spend.retry} size="sm" title={t("spend.couldNotLoad")} verb={t("spend.seeSpend")} /></Card></Grid>;
  }
  if (spend.status === "ready" && spendIsEmpty(spend.value)) {
    return <Grid kind="band"><Card body="flush" title={t("home.thisMonth")}><Empty icon="monitoring" size="sm" title={t("spend.noSpend")} /></Card></Grid>;
  }
  const value = spend.status === "ready" ? spend.value : null;
  return (
    <Grid fit kind="band">
      <Card body="kv" meta={value?.asOf && <span data-tip={t("spend.asOfTip")} tabIndex={0 /* NOSONAR focusable tooltip trigger */}>{t("spend.asOf", { date: spendDay(value.asOf) })}</span>} title={t("home.thisMonth")}>
        {value ? <Figures spend={value} /> : <FiguresSkeleton />}
      </Card>
      <Card body="flush" title={t("spend.byService")}>
        <Services loading={value === null} spend={value} />
      </Card>
    </Grid>
  );
}

function Figures({ spend }: Readonly<{ spend: Spend }>) {
  const chart = spendChart(spend);
  const reveal = useRef(!drawn);
  useEffect(() => { drawn = true; }, []);
  const format = (amount: number) => money(amount, spend.currency);
  return (
    <>
      <DetailList columns="figures" details={spendDetails(spend)} label={t("home.thisMonth")} />
      <div className="c-spend-chart">
        <TimeSeriesChart
          ceiling={chart.ceiling}
          compare={{ label: t("spend.lastMonth"), values: chart.lastMonth }}
          format={format}
          label={t("home.thisMonth")}
          limit={chart.budget === null ? undefined : { label: t("spend.budgetKey", { amount: moneyTick(chart.budget, spend.currency) }), value: chart.budget }}
          pendingFrom={chart.pendingFrom}
          points={chart.points}
          range={t("spend.runningTotal")}
          reveal={reveal.current}
          tick={(amount) => moneyTick(amount, spend.currency)}
          time={spendDay}
        />
      </div>
    </>
  );
}

/** The figures and the chart at their loaded size. */
function FiguresSkeleton() {
  return (
    <SkeletonGroup flow>
      <DetailList columns="figures" details={spendDetailsLoading()} />
      <div className="c-spend-chart"><ChartSkeleton /></div>
    </SkeletonGroup>
  );
}

function Services({ spend, loading }: Readonly<{ spend: Spend | null; loading: boolean }>) {
  const rows = spend === null ? [] : spendRows(spend);
  const currency = spend?.currency ?? "";
  return (
    <TrackList
      empty={<Empty icon="monitoring" size="sm" title={t("spend.noServices")} />}
      expected={SERVICE_SLOTS}
      header={false}
      label={t("spend.byService")}
      fold={foldSpendRows}
      loading={loading}
      preview={{ whole: true }}
      rowKey={(row: SpendRow) => row.id}
      rows={rows}
      tracks={[
        // A long service name is cut to one line; its whole name is the tooltip.
        { id: "service", header: t("spend.service"), width: "minmax(0, 1fr)", kind: "stack", lines: 1, render: (row: SpendRow) => <TrackTitle title={<span data-tip={row.name} tabIndex={0 /* NOSONAR focusable tooltip trigger */}>{row.name}</span>} /> },
        { id: "amount", header: t("spend.amount"), width: "auto", kind: "num", render: (row: SpendRow) => <span className="c-mono">{money(row.amount, currency)}</span> },
      ]}
    />
  );
}
