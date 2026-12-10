import assert from "node:assert/strict";
import test from "node:test";
import { parseShard, shardJobs } from "../tools/ui-audit/shard.mjs";

const jobs = [
  { type: "page", skin: "console", name: "worlds", width: 360 },
  { type: "state", skin: "console", name: "state:stop", width: 360 },
  { type: "page", skin: "console", name: "worlds", width: 1440 },
  { type: "state", skin: "console", name: "state:stop", width: 1440 },
  { type: "state", skin: "console", name: "state:stop@ru", width: 360 },
  { type: "page", skin: "console", name: "home", width: 360 },
];

test("the shards together run every job exactly once", () => {
  const all = [0, 1, 2, 3].flatMap((index) => shardJobs(jobs, { index, count: 4 }));
  assert.equal(all.length, jobs.length);
  assert.deepEqual(new Set(all), new Set(jobs));
});

test("the jobs of one state stay in one shard, so a lost state is judged on all its widths", () => {
  for (const index of [0, 1, 2, 3]) {
    const own = shardJobs(jobs, { index, count: 4 }).filter((job) => job.name === "state:stop");
    assert.ok(own.length === 0 || own.length === 2);
  }
});

test("no shard runs everything; unset runs everything; a bad value is refused", () => {
  assert.equal(shardJobs(jobs, null), jobs);
  assert.ok([0, 1, 2, 3].every((index) => shardJobs(jobs, { index, count: 4 }).length < jobs.length));
  assert.equal(parseShard(undefined), null);
  assert.deepEqual(parseShard("2/4"), { index: 2, count: 4 });
  for (const bad of ["4/4", "1", "a/b", "1/0"]) assert.throws(() => parseShard(bad));
});
