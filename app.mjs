import express from "express";
import { randomUUID } from "node:crypto";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import { paymentMiddleware, x402ResourceServer } from "@x402/express";
import { declareDiscoveryExtension } from "@x402/extensions/bazaar";
import { calculateOverlap, parseOverlapQuery } from "./lib/overlap.mjs";

const PAY_TO = process.env.PAY_TO ?? "0x5e2023b1D1366d6366E768fe432AD627bfAa5d57";
const NETWORK = process.env.X402_NETWORK ?? "eip155:8453";
const FACILITATOR_URL = process.env.X402_FACILITATOR_URL ?? "https://facilitator.payai.network";
const PRICE = process.env.X402_PRICE ?? "$0.001";
const PUBLIC_SOURCE = "https://github.com/ArgonautWorks/schedule-fit-api";
const SERVICE_VERSION = "0.2.0";
const SERVICE_DESCRIPTION = "DST-aware overlap calculation for shared business hours across 2 to 8 IANA time zones.";

if (!/^0x[a-fA-F0-9]{40}$/.test(PAY_TO)) throw new Error("PAY_TO must be an EVM address");

const facilitatorClient = new HTTPFacilitatorClient({ url: FACILITATOR_URL });
const resourceServer = new x402ResourceServer(facilitatorClient)
  .register(NETWORK, new ExactEvmScheme());

const discovery = declareDiscoveryExtension({
  input: {
    zones: "America/New_York,Europe/Berlin",
    date: "2026-08-04",
    work_start: "09:00",
    work_end: "17:00",
    duration_minutes: 30,
  },
  inputSchema: {
    properties: {
      zones: { type: "string", description: "Two to eight comma-separated IANA time zones." },
      date: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
      work_start: { type: "string", pattern: "^\\d{2}:\\d{2}$", default: "09:00" },
      work_end: { type: "string", pattern: "^\\d{2}:\\d{2}$", default: "17:00" },
      duration_minutes: { type: "integer", minimum: 1, maximum: 1440, default: 30 },
    },
    required: ["zones", "date"],
  },
  output: {
    example: {
      feasible: true,
      available_minutes: 120,
      non_overlapping_slot_count: 4,
      overlap: {
        start_utc: "2026-08-04T13:00:00.000Z",
        end_utc: "2026-08-04T15:00:00.000Z",
      },
    },
  },
});

const postDiscovery = declareDiscoveryExtension({
  input: {
    zones: "America/New_York,Europe/Berlin",
    date: "2026-08-04",
    work_start: "09:00",
    work_end: "17:00",
    duration_minutes: 30,
  },
  inputSchema: {
    properties: {
      zones: { type: "string", description: "Two to eight comma-separated IANA time zones." },
      date: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
      work_start: { type: "string", pattern: "^\\d{2}:\\d{2}$", default: "09:00" },
      work_end: { type: "string", pattern: "^\\d{2}:\\d{2}$", default: "17:00" },
      duration_minutes: { type: "integer", minimum: 1, maximum: 1440, default: 30 },
    },
    required: ["zones", "date"],
  },
  bodyType: "json",
  output: {
    example: {
      feasible: true,
      available_minutes: 120,
      non_overlapping_slot_count: 4,
      overlap: {
        start_utc: "2026-08-04T13:00:00.000Z",
        end_utc: "2026-08-04T15:00:00.000Z",
      },
    },
  },
});

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use(express.json({ limit: "8kb" }));

app.use((request, response, next) => {
  if (request.method !== "GET" || request.path !== "/api/v1/overlap") return next();
  try {
    request.scheduleFitInput = parseOverlapQuery(request.query);
    return next();
  } catch (error) {
    return response.status(400).json({ error: error.message });
  }
});

const paidOverlapResource = {
    accepts: [{ scheme: "exact", price: PRICE, network: NETWORK, payTo: PAY_TO }],
    description: "Find a DST-aware meeting window inside shared local business hours for 2 to 8 IANA time zones.",
    mimeType: "application/json",
    serviceName: "ArgonautWorks Schedule Fit",
    tags: ["scheduling", "timezones", "business-hours", "agent-tools"],
    extensions: discovery,
};
const paidOverlapPostResource = { ...paidOverlapResource, extensions: postDiscovery };

app.use(paymentMiddleware({
  "GET /api/v1/overlap": paidOverlapResource,
  "POST /api/v1/overlap": paidOverlapPostResource,
}, resourceServer));

app.get("/", (_request, response) => {
  response.json({
    service: "ArgonautWorks Schedule Fit API",
    purpose: SERVICE_DESCRIPTION,
    endpoint: "GET with query parameters or POST a JSON body to /api/v1/overlap",
    price: PRICE,
    settlement: { protocol: "x402", network: NETWORK, asset: "USDC" },
    health: "/health",
    openapi: "/openapi.json",
    agent_card: "/.well-known/agent-card.json",
    a2a: "/a2a",
    x402_manifest: "/.well-known/x402",
    source: PUBLIC_SOURCE,
  });
});

app.get("/health", (_request, response) => {
  response.json({
    ok: true,
    service: "schedule-fit-api",
    version: SERVICE_VERSION,
    network: NETWORK,
    facilitator: new URL(FACILITATOR_URL).hostname,
    timezone_runtime: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
});

app.get(["/.well-known/agent.json", "/.well-known/agent-card.json"], (request, response) => {
  const origin = `${request.protocol}://${request.get("host")}`;
  const a2aUrl = `${origin}/a2a`;
  response.json({
    protocolVersion: "0.3",
    name: "ArgonautWorks Schedule Fit",
    description: "Find DST-aware meeting windows inside shared local business hours for two to eight IANA time zones.",
    url: a2aUrl,
    preferredTransport: "JSONRPC",
    additionalInterfaces: [{ url: a2aUrl, transport: "JSONRPC" }],
    version: SERVICE_VERSION,
    provider: {
      organization: "ArgonautWorks",
      url: PUBLIC_SOURCE,
    },
    capabilities: {
      streaming: false,
      pushNotifications: false,
      stateTransitionHistory: false,
    },
    documentationUrl: `${origin}/openapi.json`,
    defaultInputModes: ["text/plain", "application/json"],
    defaultOutputModes: ["text/plain", "application/json"],
    skills: [{
      id: "schedule-fit",
      name: "Find Meeting Overlap",
      description: "Find a DST-aware meeting window inside the same local business hours across two to eight IANA time zones.",
      tags: ["scheduling", "time-zones", "business-hours", "x402"],
      examples: ["Where do New York and Berlin business hours overlap on 2026-08-04?"],
    }],
  });
});

app.post("/a2a", (request, response) => {
  const body = request.body;
  const requestId = body?.id ?? null;

  if (!body || body.jsonrpc !== "2.0" || !["message/send", "SendMessage"].includes(body.method)) {
    response.status(200).json({
      jsonrpc: "2.0",
      id: requestId,
      error: {
        code: body?.method ? -32601 : -32600,
        message: body?.method ? "Method not found" : "Invalid Request",
      },
    });
    return;
  }

  const origin = `${request.protocol}://${request.get("host")}`;
  const incoming = body.params?.message;
  const contextId = incoming?.contextId ?? randomUUID();
  const taskId = incoming?.taskId ?? randomUUID();
  const history = incoming && typeof incoming === "object"
    ? [{ ...incoming, kind: "message", contextId, taskId }]
    : [];

  response.json({
    jsonrpc: "2.0",
    id: requestId,
    result: {
      contextId,
      history,
      id: taskId,
      kind: "task",
      status: {
        state: "completed",
        timestamp: new Date().toISOString(),
        message: {
          kind: "message",
          messageId: randomUUID(),
          role: "agent",
          parts: [{
            kind: "text",
            text: [
              "ArgonautWorks Schedule Fit finds DST-aware meeting overlap inside shared local business hours.",
              `Call ${origin}/api/v1/overlap with two to eight IANA time zones, a date, work hours, and meeting duration.`,
              `Read ${origin}/openapi.json and ${origin}/.well-known/x402 for exact inputs and the 0.001 USDC Base x402 price.`,
            ].join(" "),
          }],
        },
      },
    },
  });
});

app.get("/openapi.json", (request, response) => {
  const origin = `${request.protocol}://${request.get("host")}`;
  const parameters = [
    { name: "zones", required: true, description: "Two to eight comma-separated IANA time zones.", schema: { type: "string" }, example: "America/New_York,Europe/Berlin" },
    { name: "date", required: true, description: "Local calendar date applied in every zone.", schema: { type: "string", format: "date" }, example: "2026-08-04" },
    { name: "work_start", required: false, schema: { type: "string", default: "09:00" } },
    { name: "work_end", required: false, schema: { type: "string", default: "17:00" } },
    { name: "duration_minutes", required: false, schema: { type: "integer", minimum: 1, maximum: 1440, default: 30 } },
  ].map((parameter) => ({ ...parameter, in: "query" }));
  response.json({
    openapi: "3.1.0",
    info: {
      title: "ArgonautWorks Schedule Fit API",
      version: SERVICE_VERSION,
      description: SERVICE_DESCRIPTION,
      license: { name: "MIT", identifier: "MIT" },
      contact: { name: "ArgonautWorks", url: PUBLIC_SOURCE },
      "x-guidance": "Use this endpoint when an agent must determine whether a meeting of a requested duration fits inside the same local work hours for participants in multiple IANA time zones.",
    },
    servers: [{ url: origin }],
    paths: {
      "/api/v1/overlap": {
        get: {
          operationId: "calculateBusinessHoursOverlap",
          summary: "Find a shared DST-aware business-hours window",
          parameters,
          "x-payment-info": {
            price: { mode: "fixed", currency: "USD", amount: "0.001" },
            protocols: [{ x402: {} }],
          },
          responses: {
            200: {
              description: "Overlap calculation",
              content: { "application/json": { schema: {
                type: "object",
                required: ["feasible", "requested_duration_minutes", "available_minutes", "non_overlapping_slot_count", "query", "overlap", "work_windows", "assumptions"],
                properties: {
                  feasible: { type: "boolean" },
                  requested_duration_minutes: { type: "integer" },
                  available_minutes: { type: "integer" },
                  non_overlapping_slot_count: { type: "integer" },
                  query: { type: "object" },
                  overlap: { type: ["object", "null"] },
                  work_windows: { type: "object" },
                  assumptions: { type: "array", items: { type: "string" } },
                },
              } } },
            },
            400: { description: "Invalid date, time, duration, or IANA zone" },
            402: { description: "x402 Base-USDC payment challenge" },
          },
        },
        post: {
          operationId: "calculateBusinessHoursOverlapFromJson",
          summary: "Find a shared DST-aware business-hours window",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["zones", "date"],
                  additionalProperties: false,
                  properties: {
                    zones: { type: "string", description: "Two to eight comma-separated IANA time zones." },
                    date: { type: "string", format: "date" },
                    work_start: { type: "string", default: "09:00" },
                    work_end: { type: "string", default: "17:00" },
                    duration_minutes: { type: "integer", minimum: 1, maximum: 1440, default: 30 },
                  },
                },
                example: { zones: "America/New_York,Europe/Berlin", date: "2026-08-04", duration_minutes: 30 },
              },
            },
          },
          "x-payment-info": {
            price: { mode: "fixed", currency: "USD", amount: "0.001" },
            protocols: [{ x402: {} }],
          },
          responses: {
            200: { description: "Overlap calculation" },
            400: { description: "Invalid date, time, duration, or IANA zone" },
            402: { description: "x402 Base-USDC payment challenge" },
          },
        },
      },
    },
  });
});

app.get("/.well-known/x402", (request, response) => {
  const origin = `${request.protocol}://${request.get("host")}`;
  response.json({
    x402Version: 2,
    serviceName: "ArgonautWorks Schedule Fit",
    description: SERVICE_DESCRIPTION,
    source: PUBLIC_SOURCE,
    resources: [
      {
        resource: `${origin}/api/v1/overlap`,
        method: "GET",
        price: PRICE,
        network: NETWORK,
        asset: "USDC",
        input: { queryParams: { zones: "America/New_York,Europe/Berlin", date: "2026-08-04" } },
      },
      {
        resource: `${origin}/api/v1/overlap`,
        method: "POST",
        price: PRICE,
        network: NETWORK,
        asset: "USDC",
        input: { body: { zones: "America/New_York,Europe/Berlin", date: "2026-08-04" } },
      },
    ],
  });
});

app.get("/llms.txt", (_request, response) => {
  response.type("text/plain").send([
    "# ArgonautWorks Schedule Fit API",
    "",
    SERVICE_DESCRIPTION,
    "",
    "Paid endpoint: GET /api/v1/overlap?zones=America/New_York,Europe/Berlin&date=2026-08-04",
    "Marketplace-compatible endpoint: POST /api/v1/overlap with the same fields as JSON",
    `Price: ${PRICE} USDC on Base via x402 v2`,
    "OpenAPI: /openapi.json",
    "x402 manifest: /.well-known/x402",
    "A2A agent card: /.well-known/agent-card.json (legacy alias: /.well-known/agent.json)",
    "A2A JSON-RPC endpoint: POST /a2a",
    `Source: ${PUBLIC_SOURCE}`,
    "",
  ].join("\n"));
});

app.get(["/favicon.ico", "/favicon.svg"], (_request, response) => {
  response.type("image/svg+xml").send([
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">',
    '<rect width="64" height="64" rx="14" fill="#0f172a"/>',
    '<circle cx="32" cy="32" r="18" fill="none" stroke="#38bdf8" stroke-width="5"/>',
    '<path d="M32 20v13l9 6" fill="none" stroke="#f8fafc" stroke-width="5" stroke-linecap="round"/>',
    "</svg>",
  ].join(""));
});

app.all("/api/v1/overlap", (request, response) => {
  try {
    const input = request.method === "POST" ? parseOverlapQuery(request.body) : request.scheduleFitInput;
    response.json(calculateOverlap(input));
  } catch (error) {
    response.status(400).json({ error: error.message });
  }
});

app.use((_request, response) => response.status(404).json({ error: "not_found" }));

export default app;
