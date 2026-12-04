import "./support/browser.ts";

import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { metricScale } from "../src/lib/metrics.ts";
import { MetricChart, metricTime, metricTimeTick } from "../src/skins/console/ui/MetricChart.tsx";

// MetricChart: one series in a card, shared by the world's Metrics tab and the root Home's host charts.

const series = (values: readonly (number | null)[]) => ({
  id: "cpu", label: "CPU", unit: "percent" as const, capacityUnit: "cores" as const,
  points: values.map((value, index) => ({ at: `2026-12-04T06:0${index}:00.000Z`, value, ...(value === null ? {} : { capacity: 2 }) })),
});

const chart = (values: readonly (number | null)[], title?: string) => {
  const item = series(values);
  return renderToStaticMarkup(createElement(MetricChart, { label: "CPU", range: "6 hours", reveal: false, scale: metricScale(item), series: item, time: metricTime("6h"), timeTick: metricTimeTick("6h"), title }));
};

test("MetricChart: a card named by its series, or by the title given, with the plot inside", () => {
  assert.match(chart([20, 30]), /<h2[^>]*>CPU<\/h2>/);
  assert.match(chart([20, 30], "CPU · spare"), /<h2[^>]*>CPU · spare<\/h2>/);
  assert.match(chart([20, 30]), /class="c-chart"/);
});

test("MetricChart: a window with no reading shows the centred empty state, not an empty plot", () => {
  const empty = chart([null, null]);
  assert.match(empty, /class="c-empty c-empty-sm" data-layout="centred"/);
  assert.doesNotMatch(empty, /class="c-chart"/);
});
