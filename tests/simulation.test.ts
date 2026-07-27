import assert from "node:assert/strict";
import test from "node:test";
import { normalizeConfig, simulate } from "../lib/simulation";

test("is deterministic for identical configuration", () => {
  assert.deepEqual(simulate(), simulate());
});

test("applies the same ingress to every routing policy", () => {
  const { results } = simulate();
  assert.equal(new Set(results.map((result) => result.metrics.ingested)).size, 1);
});

test("tenant-key routing strands capacity behind a hot partition", () => {
  const tenant = simulate().results.find((result) => result.id === "tenant_key")!;
  assert.ok(tenant.metrics.maxLagSeconds > 100);
  assert.ok(tenant.metrics.idleCapacity > 0);
  assert.equal(tenant.metrics.orderedStreams, 1);
});

test("fixed salting reduces but does not eliminate the hotspot", () => {
  const { results } = simulate();
  const tenant = results.find((result) => result.id === "tenant_key")!;
  const salted = results.find((result) => result.id === "fixed_salt")!;
  assert.ok(salted.metrics.maxLagSeconds < tenant.metrics.maxLagSeconds);
  assert.ok(salted.metrics.finalBacklog > 0);
});

test("adaptive virtual shards fit the hot tenant to headroom", () => {
  const { adaptiveShardCount, results } = simulate();
  const adaptive = results.find((result) => result.id === "adaptive")!;
  assert.ok(adaptiveShardCount > 4);
  assert.equal(adaptive.metrics.finalBacklog, 0);
  assert.equal(adaptive.metrics.orderedStreams, adaptiveShardCount);
});

test("random routing balances load by giving up key ordering", () => {
  const random = simulate().results.find((result) => result.id === "random")!;
  assert.equal(random.metrics.finalBacklog, 0);
  assert.equal(random.metrics.orderingMode, "no key order");
});

test("normalization bounds hostile input", () => {
  const config = normalizeConfig({
    partitions: 1,
    incomingPerSecond: 99999,
    capacityPerPartition: 0,
    hotKeyPercent: 100,
  });
  assert.equal(config.partitions, 4);
  assert.equal(config.incomingPerSecond, 10000);
  assert.equal(config.capacityPerPartition, 20);
  assert.equal(config.hotKeyPercent, 90);
});
