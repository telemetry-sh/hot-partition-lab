import assert from "node:assert/strict";
import test from "node:test";

async function render(path = "/") {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}-${path}`);
  const { default: worker } = await import(workerUrl.href);
  return worker.fetch(
    new Request(`http://localhost${path}`, {
      headers: { accept: path === "/" ? "text/html" : "application/json" },
    }),
    {
      ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) },
      IMAGES: {
        input() {
          throw new Error("Image optimization is not used by these tests");
        },
      },
    },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

test("server-renders the complete hot partition lab", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);
  const html = await response.text();
  assert.match(html, /Hot Partition Lab/);
  assert.match(html, /THE CLUSTER/);
  assert.match(html, /HAS CAPACITY/);
  assert.match(html, /Tenant key/);
  assert.match(html, /Fixed salt/);
  assert.match(html, /Adaptive shards/);
  assert.match(html, /Random routing/);
  assert.match(html, /Idle partitions cannot process the hot key/);
  assert.match(html, /Partition is a dimension, not trivia/);
  assert.doesNotMatch(html, /Your site is taking shape|Building your site|vinext-starter/);
});

test("simulation API exposes the hot-partition paradox", async () => {
  const response = await render("/api/simulate");
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.config.seed, 5197);
  assert.equal(payload.results.length, 4);
  const tenant = payload.results.find((result) => result.id === "tenant_key");
  const adaptive = payload.results.find((result) => result.id === "adaptive");
  assert.ok(tenant.metrics.maxLagSeconds > 0);
  assert.ok(tenant.metrics.idleCapacity > 0);
  assert.ok(adaptive.metrics.finalBacklog < tenant.metrics.finalBacklog);
});
