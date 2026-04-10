# Technical Requirements Document

## 1. Summary

This project implements a defensive Time-Off Microservice for ReadyOn using NestJS,
SQLite, `better-sqlite3`, `tsx`, and Vitest.

ReadyOn is the workflow system where employees request time off and managers approve or
reject it. HCM remains the source of truth for balances. The system therefore optimizes
for correctness under drift, partial failures, and external balance changes.

This implementation deliberately keeps date/time conflict detection out of scope. The
take-home prompt focuses on balance integrity and synchronization, not calendar overlap
rules.

## 2. Goals

- Manage the time-off request lifecycle through REST endpoints.
- Keep a fast local balance cache for user feedback.
- Reconcile local balances against authoritative HCM balances.
- Handle HCM failures defensively.
- Prove correctness with an automated test suite.

## 3. Non-Goals

- Date or time overlap conflict validation
- Scheduling and roster management
- Payroll logic
- Multi-step approval workflow orchestration

## 4. Architecture

### Main service

- NestJS application exposing ReadyOn APIs
- SQLite persistence through `better-sqlite3`
- Local repositories for balances and time-off requests
- HCM client using HTTP `fetch`

### Mock HCM service

- Separate NestJS application for deterministic test and demo scenarios
- Real-time endpoints for balance lookup, deduction, and restoration
- Batch snapshot endpoint for reconciliation
- Admin endpoints for seeding balances and forcing failure modes

### Runtime choice

- `tsx` is used for app execution because NestJS decorators need transpilation support
- Vitest is used for unit and end-to-end verification

## 5. Data Model

### Employee

- `id`
- `name`

### Location

- `id`
- `name`

### Balance

- scoped by `(employeeId, locationId)`
- `balance`
- `version`
- `syncedAt`
- `hcmUpdatedAt`
- `sourceVersion`
- `status` with `SYNCED` or `DRIFTED`

### TimeOffRequest

- `id`
- `employeeId`
- `locationId`
- `amount`
- `status` with `PENDING`, `APPROVED`, `REJECTED`, `CANCELLED`
- `deductedAt`
- `lastError`
- `createdWithHcmValidation`
- timestamps

## 6. Request Lifecycle

### Create request

- Requires an existing local balance for the employee/location scope.
- Rejects if local balance is insufficient.
- Optionally validates against HCM in real time through `validateWithHcm`.
- Does not deduct balance at creation time.
- Creates the request in `PENDING`.

### Approve request

- Only `PENDING` requests are approvable.
- Repeated approval is treated as idempotent and does not double deduct.
- Revalidates with HCM by attempting the authoritative deduction.
- On success, deducts local balance and marks the request `APPROVED`.
- On HCM rejection, local balance is reconciled to the authoritative HCM value when
  available.

### Reject request

- Only `PENDING` requests are rejectable.
- Does not affect balance.
- Repeated rejection is idempotent.

### Cancel request

- `PENDING` cancellation simply marks the request `CANCELLED`.
- `APPROVED` cancellation restores balance in HCM and locally.
- Repeated cancellation is idempotent.

## 7. API Contracts

### ReadyOn service

- `POST /time-off`
  - body: `employeeId`, `locationId`, `amount`, optional `validateWithHcm`
- `POST /time-off/:id/approve`
- `POST /time-off/:id/reject`
- `POST /time-off/:id/cancel`
- `GET /balances`
  - optional query: `employeeId`, `locationId`
- `POST /balances/sync`

### Mock HCM service

- `GET /hcm/balances/:employeeId/:locationId`
- `POST /hcm/time-off/deduct`
- `POST /hcm/time-off/restore`
- `GET /hcm/balances/snapshot`
- `POST /mock-hcm/admin/reset`
- `POST /mock-hcm/admin/balances`
- `POST /mock-hcm/admin/scenario`

## 8. Synchronization Strategy

### Real-time

- Create may optionally validate against HCM.
- Approval always attempts HCM deduction.
- Approved cancellation always attempts HCM restoration.

### Batch

- `POST /balances/sync` fetches the full HCM snapshot.
- Snapshot is interpreted as current balance state, not request history.
- Valid rows are applied even if one row is malformed.
- Malformed rows are surfaced as partial sync failures.

### Source of truth precedence

- HCM wins for balance authority.
- When local state is stale, local balances are reconciled and marked `DRIFTED`.
- A successful batch sync moves balances back to `SYNCED`.

## 9. Failure Handling

### HCM unavailable

- Real-time mutations fail with `503`.
- Local balance is left unchanged.
- The request keeps its previous business state and records the error message.

### HCM invalid response

- The service returns `502`.
- No local balance mutation is performed.

### HCM rejects insufficient balance

- The service returns `409`.
- If HCM provides the authoritative current balance, local state is reconciled to it.

### Partial batch failure

- Valid rows are processed.
- Invalid rows are reported in the sync response.

## 10. Testing Strategy

The test suite uses Vitest and covers:

- unit tests for business-rule guardrails
- end-to-end lifecycle tests over HTTP
- reconciliation tests with HCM drift
- batch sync partial-failure tests
- HCM unavailability and invalid response behavior

Coverage is generated with `vitest --coverage`.

## 11. Alternatives Considered

### Deduct on create

Rejected for this take-home because it complicates reservation semantics and makes approval
less distinct. Deducting on approval keeps the workflow easier to reason about while still
meeting the prompt.

### Trust HCM only

Rejected because the prompt explicitly says HCM validation may not be guaranteed. Local
defensive balance checks are still required.

### Event-ledger batch ingestion

Rejected because the prompt describes batch sync as the full corpus of balances. A current
state snapshot is the simpler and better fit.

### Date conflict validation

Rejected as out of scope because the prompt never requires overlap validation and the main
problem being tested is balance consistency.
