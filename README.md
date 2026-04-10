# ReadyOn Time-Off Microservice

Reviewer guide for the take-home implementation. This service models ReadyOn as the workflow system for time-off requests while treating the HCM as the authoritative source of balance data.

![ReadyOn system flow](docs/system-flow.svg)

## What This System Does

- Employees create and cancel their own time-off requests.
- Managers review only the employee-location scopes assigned to them.
- Admins manage manager assignments, trigger operational sync, and register the HCM webhook subscription.
- ReadyOn owns request workflow.
- HCM owns authoritative balances.

## Why This Version Is Stronger Than A Basic CRUD Service

- Manager access is scoped to `(employeeId, locationId)`, not global.
- HCM writes are idempotent through `operation + requestId` with a 72-hour retention window.
- Ambiguous write failures move requests to `PENDING_SYNC` instead of hiding uncertainty.
- Invalid post-write HCM responses trigger read-after-write balance reconciliation.
- HCM webhooks are signed and versioned, so stale or forged balance events are rejected.
- `GET /balances` is frontend-friendly: it auto-hydrates missing cache, best-effort refreshes known scopes, and returns freshness metadata when cached data is stale.
- Batch sync remains available as an operational safety net for recovery and bulk reconciliation.

## Core Model

- `TimeOffRequest`
  - statuses: `PENDING`, `PENDING_SYNC`, `APPROVED`, `REJECTED`, `CANCELLED`
- `Balance`
  - scope: `(employeeId, locationId)`
  - reconciliation status: `SYNCED`, `DRIFTED`
  - freshness metadata: `FRESH`, `STALE`
- `ManagerAssignment`
  - links one manager to one `(employeeId, locationId)` scope

## Main API Surface

### Product endpoints

- `GET /time-off`
- `GET /time-off/:id`
- `POST /time-off`
- `POST /time-off/:id/approve`
- `POST /time-off/:id/reject`
- `POST /time-off/:id/cancel`
- `GET /balances`

### Operational endpoints

- `POST /balances/sync`
- `POST /manager-assignments`
- `POST /integrations/hcm/webhook-subscriptions`

### System-to-system endpoint

- `POST /webhooks/hcm/balances`

## Frontend Story

This backend is designed so a frontend can stay simple:

- Employees use `GET /balances`, `GET /time-off`, and `POST /time-off` without manually orchestrating sync.
- Managers use `GET /time-off` and `GET /balances` only for their assigned employee-location scopes.
- The frontend can surface stale balance reads safely through `metadata.freshnessStatus`, `metadata.lastRefreshAttemptAt`, and `metadata.lastRefreshError`.
- Explicit sync exists for admin/support workflows, not as the primary employee UX.

## Sync And Consistency Strategy

- Real-time HCM reads and writes protect request-time correctness.
- Signed, versioned HCM webhooks keep local balances fresh without requiring a user action.
- Batch sync repairs drift after outages, webhook loss, or broader reconciliation events.
- When ReadyOn and HCM disagree, HCM wins and ReadyOn updates local cache defensively.

## Security And Authorization

- Authentication is assumed to happen upstream.
- Requests carry `X-User-Id` and `X-User-Roles`.
- Employees can only act on their own requests and balances.
- Managers can only act on scopes assigned through `POST /manager-assignments`.
- Admins own integration and operational endpoints.
- HCM webhooks require a valid subscription id, timestamp, and HMAC signature.

## Running The Project

```bash
npm install
npm run start:mock-hcm
npm run start
```

Defaults:

- ReadyOn API: `http://127.0.0.1:3000`
- Mock HCM API: `http://127.0.0.1:4100`
- SQLite DB: `./readyon.sqlite`

Useful environment variables:

- `PORT`
- `DATABASE_PATH`
- `HCM_BASE_URL`
- `MOCK_HCM_PORT`

## Testing

```bash
npm test
npm run typecheck
npm run test:coverage
```

The test suite covers:

- request lifecycle behavior
- manager assignment authorization
- HCM write idempotency
- signed webhook processing and version ordering
- stale balance refresh behavior
- batch reconciliation and failure cases

## Diagram Maintenance

The system diagram is generated from Mermaid source:

- source: `docs/system-flow.mmd`
- output: `docs/system-flow.svg`
- regenerate with: `npm run docs:diagram`

## Repo Guide

- [TRD.md](TRD.md): full technical requirements document and design rationale
- [AGENTS.md](AGENTS.md): repo operating contract and implementation rules
- [docs/system-flow.mmd](docs/system-flow.mmd): Mermaid source for the architecture diagram
- [src/time-off/time-off.service.ts](src/time-off/time-off.service.ts): request lifecycle and HCM write coordination
- [src/balances/balances.service.ts](src/balances/balances.service.ts): balance reads, refresh, webhook application, and sync
- [src/hcm/hcm-subscriptions.service.ts](src/hcm/hcm-subscriptions.service.ts): webhook subscription and signature verification
- [src/database/manager-assignments.repository.ts](src/database/manager-assignments.repository.ts): manager-to-scope authorization model
