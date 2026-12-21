import assert from "node:assert/strict";
import test from "node:test";

import { LIFE_MARKS, LIFE_MONTHS, LIFE_SPANS, lifeLine, lifeWords } from "../src/core/life-line.ts";

const DAY = 86_400_000;
const now = Date.parse("2026-12-21T12:00:00.000Z");
const wipe = (number: number, createdAt: string, closedAt: string | null) => ({ id: `gen-${number}`, number, state: closedAt === null ? "current" as const : "closed" as const, createdAt, closedAt, originRelease: `1.${number}` });
const backup = (key: string, generationId: string | null, storedAt: string, sizeBytes: number) => ({ key, archiveName: key, checksum: key, generationId, sizeBytes, storedAt, release: null, releaseSource: null });

test("a world's life: wipes oldest first as spans that end now, each with its days and its backups", () => {
  const wipes = [wipe(2, "2026-08-20T12:00:00.000Z", null), wipe(1, "2026-04-01T12:00:00.000Z", "2026-08-20T12:00:00.000Z")];
  const life = lifeLine(wipes, [backup("b", "gen-2", "2026-10-20T12:00:00.000Z", 200), backup("a", "gen-1", "2026-06-10T12:00:00.000Z", 100), backup("late", "gen-1", "2026-09-13T00:00:00.000Z", 50)], now);
  assert.equal(life.skipped, 0);
  assert.deepEqual(life.spans.map((span) => [span.number, span.days, span.current, span.release]), [[1, 142, false, "1.1"], [2, 124, true, "1.2"]]);
  assert.equal(life.from, Date.parse("2026-04-01T12:00:00.000Z"));
  assert.equal(life.spans[1]?.to, now, "the current wipe ends now");
  const [first, late] = life.spans[0]!.marks;
  assert.equal(first?.key, "a");
  assert.equal(first?.at, 70 / 141);
  assert.equal(first?.weight, .5, "a backup's weight is its size against the largest");
  assert.equal(late?.at, 1, "a backup stored after its wipe closed stands at the wipe's end, never outside it");
  assert.equal(life.spans[1]?.marks[0]?.at, 61 / 123);
  assert.equal(lifeWords(life, now), "2 wipes · 265 days · 3 backups");
});

test("a world's life: a backup of no wipe stands where its time falls; a time that cannot be read is left out", () => {
  const wipes = [wipe(1, "2026-04-01T12:00:00.000Z", "2026-08-20T12:00:00.000Z"), wipe(2, "2026-08-20T12:00:00.000Z", null), wipe(3, "soon", null)];
  const life = lifeLine(wipes, [backup("legacy", null, "2026-05-01T12:00:00.000Z", 10), backup("broken", "gen-2", "never", 10)], now);
  assert.deepEqual(life.spans.map((span) => span.marks.map((mark) => mark.key)), [["legacy"], []]);
  assert.equal(lifeWords(lifeLine([wipes[1]!], [], now), now), "1 wipe · 124 days");
  assert.deepEqual(lifeLine([], [], now), { skipped: 0, spans: [], from: null });
});

test("a world's life: a closed wipe with no closing time ends where the next begins", () => {
  const life = lifeLine([wipe(1, "2026-04-01T12:00:00.000Z", "x"), wipe(2, "2026-04-11T12:00:00.000Z", null)], [], now);
  assert.equal(life.spans[0]?.to, Date.parse("2026-04-11T12:00:00.000Z"));
  assert.equal(life.spans[0]?.days, 11);
});

test("a world's life: months turn inside a span, and the line keeps to its caps", () => {
  const year = lifeLine([wipe(1, "2026-01-15T00:00:00.000Z", null)], [], Date.parse("2026-04-15T00:00:00.000Z")).spans[0]!;
  assert.equal(year.months.length, 3, "February, March and April begin inside it");
  assert.ok(year.months.every((at, index) => at > 0 && at < 1 && (index === 0 || at > year.months[index - 1]!)));
  assert.deepEqual(lifeLine([wipe(1, "2020-01-15T00:00:00.000Z", null)], [], now).spans[0]?.months, [], `no notches past ${LIFE_MONTHS} months`);
  const many = Array.from({ length: LIFE_SPANS + 3 }, (_, index) => wipe(index + 1, new Date(now - (20 - index) * DAY).toISOString(), index === LIFE_SPANS + 2 ? null : new Date(now - (19 - index) * DAY).toISOString()));
  const long = lifeLine(many, Array.from({ length: LIFE_MARKS + 5 }, (_, index) => backup(`k${index}`, `gen-${LIFE_SPANS + 3}`, new Date(now - (LIFE_MARKS + 5 - index) * 60_000).toISOString(), 1)), now);
  assert.equal(long.skipped, 3, "the oldest wipes are a count");
  assert.equal(long.spans[0]?.number, 4);
  assert.equal(long.spans.at(-1)?.marks.length, LIFE_MARKS, "the newest backups stay");
  assert.equal(long.spans.at(-1)?.marks.at(-1)?.key, `k${LIFE_MARKS + 4}`);
});
