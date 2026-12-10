// One CI job runs one shard of the gate's jobs (AUDIT_SHARD=index/count, index from 0).
// The jobs of one state stay together: the gate calls a state lost when every probe of it
// found nothing, so a shard that held only some of its widths would report a false loss.
// Groups go round the shards in plan order, so each shard gets every kind of job.

/** `{ index, count }` from "index/count", null when unset; throws on anything else. */
export function parseShard(value) {
  if (value === undefined || value === "") return null;
  const match = /^(\d+)\/(\d+)$/.exec(value);
  const index = Number(match?.[1]);
  const count = Number(match?.[2]);
  if (!match || count < 1 || index >= count) throw new Error(`AUDIT_SHARD must be index/count with index < count, not ${value}`);
  return { index, count };
}

export function shardJobs(jobs, shard) {
  if (shard === null) return jobs;
  const groups = new Map();
  for (const [at, job] of jobs.entries()) {
    const key = job.type === "state" ? `state|${job.skin}|${job.name}` : `job|${at}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(job);
  }
  return [...groups.values()].filter((_, at) => at % shard.count === shard.index).flat();
}
