# FINCORE — Distributed Payment & Refund Orchestration Platform

FINCORE is a production-style fintech payment and refund orchestration simulator built with **Next.js App Router**, **TypeScript**, **Drizzle ORM**, and **Neon Serverless PostgreSQL**, designed for free-tier deployment on **Vercel Hobby**.

> **Simulation Disclaimer:** FINCORE simulates internal payment infrastructure using virtual INR minor units (paise) and simulated provider adapters (`Provider Alpha`, `Provider Beta`, `Provider Gamma`). It does not process real money or store real card/bank credentials.

---

## Core Engineering Mechanisms

1. **Idempotency Engine (`POST /api/v1/payments`, `/api/v1/refunds`)**:
   - Uses atomic PostgreSQL `INSERT ... ON CONFLICT DO NOTHING` combined with `SELECT ... FOR UPDATE` row-level locking on `idempotency_keys(scope, idempotency_key)`.
   - Computes deterministic SHA-256 payload fingerprints (`canonicalJsonStringify`); reusing a key with a mismatched payload returns `409 IDEMPOTENCY_CONFLICT`.
   - Sequential retries and simultaneous concurrent bursts (`Promise.all`) produce exactly **one logical payment** and **one ledger posting**.
2. **Payment State Machine**:
   - Strict transitions: `CREATED → PROCESSING → SUCCEEDED | FAILED | UNCERTAIN`, `UNCERTAIN → SUCCEEDED | FAILED`, `SUCCEEDED → PARTIALLY_REFUNDED → REFUNDED`.
   - Invalid transitions return `422 INVALID_STATE_TRANSITION`.
   - Provider timeouts enter `UNCERTAIN` rather than blindly failing, allowing safe status recovery via `POST /api/v1/payments/:id/confirm`.
3. **Immutable Double-Entry Financial Ledger**:
   - All monetary values use integer paise (`bigint`).
   - Enforces `total_debit_paise = total_credit_paise AND total_debit_paise > 0` at both the application layer and PostgreSQL `CHECK` constraint.
   - PostgreSQL `BEFORE UPDATE OR DELETE` triggers (`trg_immutable_ledger_entries`, `trg_immutable_ledger_transactions`) enforce append-only immutability; corrections use compensating reversal entries.
4. **Transactional Outbox & Webhook Center**:
   - Events (`payment.created`, `payment.succeeded`, `payment.failed`, `refund.succeeded`, `payment.reconciled`, etc.) are persisted to `outbox_events` inside the same database transaction as the payment/refund mutation.
   - Supports Upstash QStash signed dispatch (`/api/v1/internal/outbox/process`) or direct/local worker dispatch (`npm run worker:outbox`).
   - Verifies HMAC-SHA256 webhook signatures, deduplicates repeated `eventId` deliveries, and protects terminal states from delayed out-of-order events.
5. **Reconciliation Engine**:
   - Compares internal payments against `provider_settlement_records` and flags `AMOUNT_MISMATCH`, `STATUS_MISMATCH`, `MISSING_INTERNAL`, `MISSING_PROVIDER`, and `DUPLICATE_PROVIDER` without altering historical ledger records.

---

## Local Development Setup

```bash
npm install
cp .env.example .env.local
# Populate DATABASE_URL and AUTH_SECRET in .env.local
npm run db:push
npm run db:migrate
npm run db:seed
npm run dev
```

### Demo RBAC Credentials

| Role | Email | Password |
| :--- | :--- | :--- |
| `ADMIN` | `admin@fincore.dev` | `Admin@1234` |
| `OPERATOR` | `operator@fincore.dev` | `Operator@1234` |
| `FINANCE` | `finance@fincore.dev` | `Finance@1234` |
| `VIEWER` | `viewer@fincore.dev` | `Viewer@1234` |

---

## Quality Checks & Testing

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

Load test script (with k6):
```bash
k6 run -e BASE_URL=http://localhost:3000 tests/load/fincore-k6.js
```

---

## Vercel Free-Tier Deployment Checklist

- [x] Next.js App Router on Vercel Node.js Fluid Compute (no permanent background worker required)
- [x] Neon Serverless PostgreSQL (`DATABASE_URL` + `DATABASE_URL_UNPOOLED`)
- [x] `AUTH_SECRET` & `INTERNAL_WORKER_SECRET` configured in Vercel environment variables
- [x] Optional `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` & `QSTASH_TOKEN` with graceful fallback
- [x] Health check verified at `/api/v1/health`
- [x] OpenAPI 3.1 spec served at `/api/v1/openapi.json`
