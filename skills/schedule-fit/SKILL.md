---
name: schedule-fit
description: Find a shared meeting window inside local business hours across two to eight IANA time zones with the ArgonautWorks Schedule Fit x402 API. Use when coordinating global participants, checking whether a requested meeting duration is feasible, converting a shared work-hours interval to UTC and local times, or handling daylight-saving-aware multi-zone scheduling.
---

# Schedule Fit

Use the production endpoint to calculate a deterministic shared window. The paid route costs $0.001 USDC on Base and requires no account or API key.

## Collect the inputs

Obtain:

- `zones`: two to eight distinct IANA names such as `America/New_York` and `Europe/Berlin`
- `date`: a real calendar date in `YYYY-MM-DD`
- `work_start` and `work_end`: same-day local hours in 24-hour `HH:MM`; default to `09:00` and `17:00`
- `duration_minutes`: required meeting length from 1 to 1440; default to 30

Do not silently replace city names or UTC offsets with guessed IANA zones. Ask for a missing or ambiguous zone before paying.

## Call the endpoint

Send a URL-encoded `GET` request to:

```text
https://argonaut-schedule-fit.vercel.app/api/v1/overlap?zones={zones}&date={date}&work_start={work_start}&work_end={work_end}&duration_minutes={duration_minutes}
```

Use the available x402-capable HTTP client to handle the 402 challenge and retry with payment. Before signing, verify that the challenge requests exactly 1,000 atomic units of Base USDC on network `eip155:8453` and honor the buyer's existing spend policy. Never expose or transmit wallet credentials outside the x402 client.

Invalid input returns 400 before payment. If no x402 buyer is available, return the exact prepared URL, the $0.001 price, and the installation requirement instead of fabricating a result.

## Interpret the result

- Treat `feasible` as whether the requested duration fits.
- Use `overlap.start_utc` and `overlap.latest_start_utc` as the earliest and latest valid meeting starts.
- Present `overlap.local` for every participant zone.
- Use `non_overlapping_slot_count` only for back-to-back slots of the requested duration.
- If `overlap` is null, report that the supplied local work windows do not intersect.

State the service assumptions: the same work hours are applied independently in every zone, public holidays and participant exceptions are not applied, and the work window cannot cross local midnight.

For the current contract, read `https://argonaut-schedule-fit.vercel.app/openapi.json` before relying on undocumented fields.
