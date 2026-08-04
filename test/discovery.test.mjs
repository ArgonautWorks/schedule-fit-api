import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import app from "../app.mjs";

async function withServer(run) {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.close();
    await once(server, "close");
  }
}

test("publishes one documented paid scheduling route", async () => {
  await withServer(async (origin) => {
    const [root, health, openapi, manifest] = await Promise.all([
      fetch(origin).then((response) => response.json()),
      fetch(`${origin}/health`).then((response) => response.json()),
      fetch(`${origin}/openapi.json`).then((response) => response.json()),
      fetch(`${origin}/.well-known/x402`).then((response) => response.json()),
    ]);
    assert.equal(root.price, "$0.001");
    assert.equal(health.version, "0.1.0");
    const operation = openapi.paths["/api/v1/overlap"].get;
    assert.equal(operation.operationId, "calculateBusinessHoursOverlap");
    assert.deepEqual(operation["x-payment-info"], {
      price: { mode: "fixed", currency: "USD", amount: "0.001" },
      protocols: [{ x402: {} }],
    });
    assert.equal(manifest.resources.length, 1);
    assert.equal(manifest.resources[0].price, "$0.001");
  });
});

test("rejects invalid query input before presenting a payment challenge", async () => {
  await withServer(async (origin) => {
    const invalid = await fetch(`${origin}/api/v1/overlap?zones=UTC&date=2026-08-04`);
    assert.equal(invalid.status, 400);
    assert.match((await invalid.json()).error, /2 to 8/);

    const valid = await fetch(`${origin}/api/v1/overlap?zones=America%2FNew_York%2CEurope%2FBerlin&date=2026-08-04`);
    assert.equal(valid.status, 402);
    const encodedChallenge = valid.headers.get("payment-required");
    assert.ok(encodedChallenge);
    const challenge = JSON.parse(Buffer.from(encodedChallenge, "base64").toString("utf8"));
    assert.equal(challenge.x402Version, 2);
    assert.equal(challenge.accepts[0].amount, "1000");
  });
});
