# Schedule Fit API

A deterministic x402 API that finds a shared meeting window inside the same local business hours for participants in two to eight IANA time zones.

Production: <https://argonaut-schedule-fit.vercel.app>

Install the buyer workflow in supported coding agents:

```bash
npx skills add ArgonautWorks/schedule-fit-api --skill schedule-fit
```

## Paid route

```text
GET /api/v1/overlap
  ?zones=America/New_York,Europe/Berlin
  &date=2026-08-04
  &work_start=09:00
  &work_end=17:00
  &duration_minutes=30

POST /api/v1/overlap
{"zones":"America/New_York,Europe/Berlin","date":"2026-08-04","work_start":"09:00","work_end":"17:00","duration_minutes":30}
```

The endpoint costs `$0.001` USDC on Base. Invalid GET query inputs are rejected before the payment challenge; POST callers should follow the published schema before paying. Successful output includes the shared UTC interval, its local representation in every zone, available minutes, requested-duration feasibility, and the number of non-overlapping slots.

The POST form is listed on PayanAgent at <https://payanagent.com/x402/kh76a21tcy1z0fh5s1vqnwppqs8bt6m8>. PayanAgent relays the original x402 challenge and settles the one buyer payment directly to the ArgonautWorks receiving wallet.

The calculation uses the runtime's IANA/ICU timezone rules and handles daylight-saving offsets. It deliberately does not apply public holidays or participant-specific exceptions.

The service has no upstream API or model cost. A fifteen-minute Base monitor attributes only confirmed external 1,000-atomic-unit EIP-3009 USDC transfers to product revenue; ordinary transfers, other amounts, duplicate transactions, and the guarded discovery self-seed are excluded.

The A2A agent card at `/.well-known/agent-card.json` advertises Schedule Fit through a JSON-RPC transport. Its legacy `/.well-known/agent.json` alias serves the same card, and free `POST /a2a` implements the `message/send` discovery flow.

## Free discovery

- `/`
- `/health`
- `/openapi.json`
- `/.well-known/agent-card.json`
- `/.well-known/agent.json`
- `/a2a`
- `/.well-known/x402`
- `/llms.txt`

## Local verification

```bash
npm install
npm test
npm run check
```

The official discovery audit should resolve the GET and POST forms as two paid operations:

```bash
npx --yes @agentcash/discovery@latest https://argonaut-schedule-fit.vercel.app
```

Environment overrides:

- `PAY_TO`: Base receiving address
- `X402_NETWORK`: defaults to `eip155:8453`
- `X402_FACILITATOR_URL`: defaults to PayAI
- `X402_PRICE`: defaults to `$0.001`
