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
    assert.equal(health.version, "0.2.0");
    const operation = openapi.paths["/api/v1/overlap"].get;
    assert.equal(operation.operationId, "calculateBusinessHoursOverlap");
    assert.deepEqual(operation["x-payment-info"], {
      price: { mode: "fixed", currency: "USD", amount: "0.001" },
      protocols: [{ x402: {} }],
    });
    assert.equal(openapi.paths["/api/v1/overlap"].post.operationId, "calculateBusinessHoursOverlapFromJson");
    assert.equal(manifest.resources.length, 2);
    assert.equal(manifest.resources[0].price, "$0.001");
  });
});

test("A2A agent card declares the Schedule Fit JSON-RPC transport", async () => {
  await withServer(async (origin) => {
    const [cardResponse, aliasResponse] = await Promise.all([
      fetch(`${origin}/.well-known/agent-card.json`),
      fetch(`${origin}/.well-known/agent.json`),
    ]);
    assert.equal(cardResponse.status, 200);
    assert.equal(aliasResponse.status, 200);
    const card = await cardResponse.json();
    assert.deepEqual(await aliasResponse.json(), card);
    assert.equal(card.name, "ArgonautWorks Schedule Fit");
    assert.equal(card.protocolVersion, "0.3");
    assert.equal(card.url, `${origin}/a2a`);
    assert.equal(card.preferredTransport, "JSONRPC");
    assert.deepEqual(card.additionalInterfaces, [{ url: `${origin}/a2a`, transport: "JSONRPC" }]);
    assert.equal(card.version, "0.2.0");
    assert.equal(card.documentationUrl, `${origin}/openapi.json`);
    assert.deepEqual(card.skills.map(({ id }) => id), ["schedule-fit"]);
    assert.ok(card.skills[0].tags.includes("x402"));
  });
});

test("A2A message/send returns a completed Schedule Fit discovery task", async () => {
  await withServer(async (origin) => {
    const response = await fetch(`${origin}/a2a`, {
      method: "POST",
      headers: { "content-type": "application/json", "a2a-version": "0.3" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: "registry-probe",
        method: "message/send",
        params: {
          message: {
            kind: "message",
            messageId: "probe-message",
            role: "user",
            parts: [{ kind: "text", text: "What can you do?" }],
          },
        },
      }),
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.jsonrpc, "2.0");
    assert.equal(body.id, "registry-probe");
    assert.equal(body.result.kind, "task");
    assert.equal(body.result.status.state, "completed");
    assert.equal(body.result.status.message.role, "agent");
    assert.match(body.result.status.message.parts[0].text, /DST-aware meeting overlap/);
    assert.match(body.result.status.message.parts[0].text, /0\.001 USDC/);
  });
});

test("POST route exposes the same one-millitoken x402 challenge", async () => {
  await withServer(async (origin) => {
    const response = await fetch(`${origin}/api/v1/overlap`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ zones: "America/New_York,Europe/Berlin", date: "2026-08-04" }),
    });
    assert.equal(response.status, 402);
    const challenge = JSON.parse(Buffer.from(response.headers.get("payment-required"), "base64").toString("utf8"));
    assert.equal(challenge.accepts[0].amount, "1000");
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
