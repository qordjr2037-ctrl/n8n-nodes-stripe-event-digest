# n8n-nodes-stripe-event-digest

An [n8n](https://n8n.io) community node that turns raw Stripe webhook events into something a human can act on:

- **category**: new subscription, trial started / converted / ending, upgrade, downgrade, cancel scheduled, churn, past due, payment, payment failed, refund, dispute, checkout completed, new customer
- **MRR change** (monthly-normalized across day / week / month / year prices, quantities and multi-item subscriptions)
- **amount** in major units (zero-decimal currencies like JPY and KRW handled)
- **severity** (good / warn / bad) and a **one-line summary** ready for Slack, Discord, email or a Google Sheet row

No credentials, no network calls, no dependencies. It is a pure transform node.

## Install

Self-hosted n8n: **Settings → Community Nodes → Install** and enter `n8n-nodes-stripe-event-digest`.

## Typical workflow

`Stripe Trigger` (or `Webhook`) → **Stripe Event Digest** (Only Categories: churn, payment failed, downgrade) → `Slack` message `{{$json.summary}}`

Example output:

```json
{
  "category": "upgrade",
  "severity": "good",
  "customer": "cus_123",
  "mrr_monthly": 100,
  "mrr_delta": 51,
  "currency": "USD",
  "summary": "Upgrade — cus_123 — MRR +51.00 USD"
}
```

## Options

| Option | Meaning |
|---|---|
| Event Field | Path to the event in the item. Empty = auto (item itself, or `body` from a Webhook node) |
| Only Categories | Drop everything except these categories |
| Keep Original Event | Attach the raw event as `event` |

## Hosted version

If you would rather not run and repair these automations yourself, **FlowMate** designs Stripe → Slack / Sheets / email automations from a plain-English description, hosts them (20,000 runs a month) and repairs them when they break. The first workflow design is free: https://4eok.185.8.106.224.sslip.io/h/L116?utm_source=n8n

## License

MIT
