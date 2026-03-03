# Polymarket Bitcoin 5-Min Pair Bot

Long-running bot for Polymarket that targets Bitcoin 5-minute markets and enforces:

- At most one open `UP` order and one open `DOWN` order per event
- Both orders are `BUY` limit orders at `ORDER_PRICE` (default `0.40`)
- Restart-safe behavior by reconciling from exchange open orders

## Strategy Behavior

- Market selection: strict title regex matching Bitcoin + 5-minute phrasing.
- Reconciliation source of truth: exchange open orders for your account.
- Missing side placement: if only one side exists, place only the missing side.
- Partial fills: treated as existing open order, no top-up.
- Non-tradable/closed event: cancel remaining bot orders on that event.
- Duplicate side orders: keep the oldest, cancel extras.

## Quick Start

1. Copy `.env.example` to `.env` and set credentials.
2. Install dependencies:

```bash
npm install
```

3. Run in dry-run first:

```bash
DRY_RUN=true npm run dev
```

4. Run live:

```bash
DRY_RUN=false npm run dev
```

## Docker

```bash
docker compose up --build -d
```

Health endpoint:

```bash
curl http://localhost:8080/healthz
```

## Environment Variables

- `POLY_API_KEY` required
- `POLY_API_SECRET` required
- `POLY_PRIVATE_KEY` required
- `POLY_ADDRESS` required
- `ORDER_PRICE` default `0.40`
- `ORDER_SIZE_SHARES` required, positive
- `SCAN_INTERVAL_SECONDS` default `15`
- `MARKET_TITLE_REGEX` optional override
- `MAX_CONCURRENT_EVENTS` optional positive integer
- `HEALTH_PORT` default `8080`
- `LOG_LEVEL` one of `debug|info|warn|error`
- `DRY_RUN` boolean (`true` recommended initially)

## Important Note

Polymarket order submission/cancellation auth details can vary by deployment and account setup.  
If your endpoint contract differs, update `src/polymarket/client.ts` request payload/headers to match your API credentials flow.
