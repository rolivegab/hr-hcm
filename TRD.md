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

This implementation also assumes authentication happens upstream. The service does not
perform login or token validation itself. Instead, it requires trusted
`X-User-Id` and `X-User-Roles` headers on every ReadyOn API request. The service uses a
single authenticated principal plus role claims, not separate employee and manager
identity headers. Employees are limited to their own resource scope. Managers are
authorized only for employee/location scopes explicitly assigned to them. Admin actors are reserved for
integration setup operations such as creating the HCM webhook subscription.

ReadyOn also accepts versioned HCM balance webhooks. These webhook endpoints are trusted
system-to-system integration paths and are not protected by ReadyOn user headers. Trust is
established through an explicit subscription flow: ReadyOn creates the webhook
subscription in HCM, HCM returns a subscription identifier and signing secret, ReadyOn
stores both, and all later webhook deliveries must present a valid signature. To prevent
out-of-order overwrites, webhook updates are only applied when their `sourceVersion` is
newer than the currently stored HCM version for the same `(employeeId, locationId)` scope.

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
- Global request guard requiring `X-User-Id` and `X-User-Roles` on ReadyOn endpoints
- Role-aware authorization checks for employee, manager, and admin personas
- Outbound webhook subscription registration from ReadyOn to HCM
- Public HCM webhook endpoint for near-real-time balance updates
- Stored HCM subscription secret and identifier for webhook verification
- Version-aware webhook application to reject stale or duplicate events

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
- `sourceVersion` as the latest HCM-applied version number
- `status` with `SYNCED` or `DRIFTED`
- `metadata.freshnessStatus` with `FRESH` or `STALE`
- `metadata.lastRefreshAttemptAt`
- `metadata.lastRefreshError`
- `metadata.lastSuccessfulRefreshAt`

### TimeOffRequest

- `id`
- `employeeId`
- `locationId`
- `amount`
- `status` with `PENDING`, `PENDING_SYNC`, `APPROVED`, `REJECTED`, `CANCELLED`
- `deductedAt`
- `lastError`
- `createdWithHcmValidation`
- timestamps

### ManagerAssignment

- scoped by `(employeeId, locationId)`
- `managerId`
- timestamps

## 6. Request Lifecycle

All ReadyOn lifecycle operations require `X-User-Id` and `X-User-Roles`.

- `X-User-Id` identifies the authenticated actor.
- `X-User-Roles` is a comma-separated role list such as `employee`, `manager`, or `admin`.
- For employee-scoped actions, the implementation assumes an employee actor's `X-User-Id`
  matches the target `employeeId`.
- For manager-scoped actions, the implementation requires an admin-managed assignment for
  the exact `(employeeId, locationId)` scope.

### Create request

- Hydrates the employee/location balance scope from HCM when the local cache is missing.
- Requires the actor to have the `employee` role.
- Requires body `employeeId` to match `X-User-Id`.
- Rejects if local balance is insufficient.
- Performs a best-effort HCM validation before creating the request when local cache
  already exists.
- Does not deduct balance at creation time.
- Creates the request in `PENDING`.

Design note:

- The frontend is not expected to choose a validation strategy.
- ReadyOn hydrates missing balances from HCM automatically and attempts create-time HCM
  validation internally when cached data already exists.
- If the local cache already exists and HCM is temporarily unavailable, ReadyOn may still
  accept the request based on its local balance check to keep request capture available.
- The authoritative enforcement point remains approval, where HCM deduction is always
  attempted.
- This keeps the employee request-creation flow frontend-friendly while preserving HCM
  authority at approval time.

### Approve request

- `PENDING` requests are approvable.
- `PENDING_SYNC` requests created by an earlier ambiguous approval failure are also
  retryable through the same approval endpoint.
- Requires the actor to have the `manager` role.
- Requires the request scope to be assigned to that manager.
- Repeated approval is treated as idempotent and does not double deduct.
- Revalidates with HCM by attempting the authoritative deduction.
- On success, deducts local balance and marks the request `APPROVED`.
- On HCM rejection, local balance is reconciled to the authoritative HCM value when
  available.
- On ambiguous HCM availability or response failures, the request moves to `PENDING_SYNC`
  so operators can retry safely with the same request id.
- If a later retry receives a definitive HCM business rejection, the request returns to
  `PENDING` because the approval outcome is no longer ambiguous.

### Reject request

- Only `PENDING` requests are rejectable.
- Requires the actor to have the `manager` role.
- Requires the request scope to be assigned to that manager.
- Does not affect balance.
- Repeated rejection is idempotent.

### Cancel request

- `PENDING` cancellation simply marks the request `CANCELLED`.
- `APPROVED` cancellation restores balance in HCM and locally.
- `PENDING_SYNC` requests created by an earlier ambiguous cancellation failure remain
  retryable through the same cancellation endpoint.
- If a later retry receives a definitive HCM business rejection, the request returns to
  `APPROVED` because the cancellation outcome is no longer ambiguous.
- Employee actors may cancel only their own requests.
- Manager actors may cancel only assigned employee/location requests.
- Repeated cancellation is idempotent.

## 7. API Contracts

### ReadyOn service

- All ReadyOn endpoints require `X-User-Id` and `X-User-Roles`.
- Product-facing endpoints used by the frontend are intentionally small and should handle
  hydration and reconciliation internally whenever possible.
- `GET /time-off`
  - authorization: requires `employee` or `manager` role
  - employees receive only their own requests
  - managers receive only assigned employee/location requests
- `GET /time-off/:id`
  - authorization: requires `employee` or `manager` role
  - employees may retrieve only their own request
  - managers may retrieve only assigned employee/location requests
- `POST /time-off`
  - body: `employeeId`, `locationId`, `amount`
  - authorization: requires `employee` role and `body.employeeId === X-User-Id`
- `POST /time-off/:id/approve`
  - authorization: requires `manager` role
  - manager must be assigned to the request scope
- `POST /time-off/:id/reject`
  - authorization: requires `manager` role
  - manager must be assigned to the request scope
- `POST /time-off/:id/cancel`
  - authorization: requires `employee` or `manager` role
  - employee actors may cancel only their own requests
  - manager actors may cancel only assigned employee/location requests
- `GET /balances`
  - optional query: `employeeId`, `locationId`
  - authorization: requires `employee` or `manager` role
  - automatically hydrates balances from HCM when the local cache is empty
  - best-effort refreshes known scopes from HCM on read
  - if refresh fails for a known cached scope, returns the cached balance with freshness
    metadata marked `STALE` instead of failing the whole screen
  - employees receive only their own balances
  - managers receive only assigned employee/location balances
- `POST /balances/sync`
  - authorization: requires `admin` role
  - operational reconciliation endpoint, not a normal frontend workflow endpoint
  - may reconcile all balances or a targeted `employeeId` slice
  - exists as a safety net for incident recovery, webhook outages, and bulk drift repair
- `POST /manager-assignments`
  - authorization: requires `admin` role
  - assigns a manager to one `(employeeId, locationId)` scope
  - defines which requests and balances a manager may review or act on
- `POST /integrations/hcm/webhook-subscriptions`
  - authenticated ReadyOn endpoint that asks HCM to create a webhook subscription
  - authorization: requires `admin` role
  - builds callback URL from the current ReadyOn origin
  - stores returned `subscriptionId` and signing secret locally
- `POST /webhooks/hcm/balances`
  - public system endpoint used by HCM
  - body: `events[]` of versioned balance updates
  - headers: `X-HCM-Subscription-Id`, `X-HCM-Timestamp`, `X-HCM-Signature`
  - authentication: signature must match the stored secret for the subscription
  - ordering rule: apply only when `sourceVersion` is newer than the stored version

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

- `GET /balances` automatically hydrates missing cache and best-effort refreshes known scopes.
- Create automatically hydrates a missing balance scope from HCM.
- Create also performs best-effort HCM validation when a cached scope already exists.
- Approval always attempts HCM deduction.
- Approved cancellation always attempts HCM restoration.
- ReadyOn sends its UUID request id on approval and cancellation.
- HCM treats `operation + requestId` as an idempotency key and retains successful
  mutation records for 72 hours to absorb retries safely.
- HCM may also push balance changes to ReadyOn through versioned webhooks.
- ReadyOn initiates webhook registration because HCM does not know ReadyOn instances in advance.

### Batch

- `POST /balances/sync` fetches the full HCM snapshot.
- This endpoint is treated as an admin/support reconciliation tool rather than a normal
  employee-facing product API.
- It exists intentionally even though `GET /balances` and request flows already do
  targeted refreshes, because some inconsistencies are better repaired in bulk.
- Example uses include webhook delivery outages, recovery after HCM incidents, support-led
  reconciliation, and periodic background repair of balances that have not been touched by
  recent user actions.
- Snapshot is interpreted as current balance state, not request history.
- Valid rows are applied even if one row is malformed.
- Malformed rows are surfaced as partial sync failures.

Design note:

- The presence of `POST /balances/sync` is not a frontend flaw.
- It is an operational recovery mechanism that complements, rather than replaces,
  real-time hydration, request-time HCM validation, and signed webhook updates.

### Source of truth precedence

- HCM wins for balance authority.
- When local state is stale, local balances are reconciled and marked `DRIFTED`.
- A successful batch sync moves balances back to `SYNCED`.
- Webhook updates are applied only if `incoming.sourceVersion > stored.sourceVersion`.
- Older or duplicate webhook versions are ignored to prevent out-of-order corruption.
- Reconciliation status and freshness are modeled separately:
  - `status` answers whether the stored balance reflects a known HCM disagreement such as
    drift correction
  - `metadata.freshnessStatus` answers whether the current read was recently refreshed or
    whether ReadyOn had to fall back to cached data because HCM could not be reached

## 9. Failure Handling

### HCM unavailable

- Real-time mutations fail with `503`.
- Local balance is left unchanged.
- The request moves to `PENDING_SYNC` and records the error message for side-effecting
  approval or approved-cancellation writes.
- Pre-commit failures are therefore explicit and retryable instead of remaining ordinary
  `PENDING` requests.
- If a later retry receives a definitive HCM business rejection, the request returns to
  its last stable workflow state because the outcome is no longer ambiguous.
- For `GET /balances`, known cached scopes are still returned, but their freshness metadata
  is marked `STALE` and the refresh error is stored for the frontend.

### HCM invalid response

- The service returns `502`.
- No local balance mutation is performed.
- For approval and approved-cancellation writes, ReadyOn performs a best-effort
  read-after-write balance fetch before returning `502`.
- If that follow-up read succeeds, ReadyOn reconciles its local balance cache to the
  authoritative HCM balance even though the request workflow outcome remains unresolved.
- The request also moves to `PENDING_SYNC` so the manager or employee can retry the same
  business operation safely.
- Retried approval or cancellation calls reuse the same ReadyOn request id so HCM can
  replay the prior successful mutation instead of applying it twice when the earlier
  response was lost or malformed.

### HCM rejects insufficient balance

- The service returns `409`.
- If HCM provides the authoritative current balance, local state is reconciled to it.
- Requests that were temporarily in `PENDING_SYNC` are moved back to their last stable
  workflow state instead of remaining stuck in an unresolved state.

### Partial batch failure

- Valid rows are processed.
- Invalid rows are reported in the sync response.

### Out-of-order webhook delivery

- ReadyOn accepts that webhook delivery may be delayed, duplicated, or reordered.
- Each webhook event carries a monotonically increasing `sourceVersion`.
- ReadyOn ignores stale or duplicate webhook events for a balance scope when the incoming
  version is not newer than the stored version.

### Forged webhook delivery

- ReadyOn requires a valid subscription identifier and HMAC signature on every webhook.
- The signing secret is issued by HCM during webhook subscription creation and stored by
  ReadyOn.
- Unsigned or invalidly signed webhook requests are rejected.

### Missing identity headers

- ReadyOn returns `401` when `X-User-Id` is missing.
- ReadyOn returns `401` when `X-User-Roles` is missing.

### Role or scope violations

- ReadyOn returns `403` when an employee tries to access or mutate another employee's
  data.
- ReadyOn returns `403` when a manager tries to read or mutate an unassigned
  `(employeeId, locationId)` scope.
- ReadyOn returns `403` when an actor without the required role attempts a protected
  operation, such as employee approval or manager-only approval/rejection.

## 10. Testing Strategy

The test suite uses Vitest and covers:

- unit tests for business-rule guardrails
- end-to-end lifecycle tests over HTTP
- reconciliation tests with HCM drift
- batch sync partial-failure tests
- HCM unavailability and invalid response behavior
- missing auth header handling
- employee-scoped authorization enforcement
- manager-only approval and rejection enforcement
- assignment-scoped manager request and balance access enforcement
- webhook subscription creation
- public webhook ingestion
- unsigned webhook rejection
- stale webhook version rejection

Coverage is generated with `vitest --coverage`.

## 11. Alternatives Considered

### Deduct on create

Rejected for this take-home because it complicates reservation semantics and makes approval
less distinct. Deducting on approval keeps the workflow easier to reason about while still
meeting the prompt.

### Frontend-managed sync buttons

Rejected as the primary product model. The frontend should not need to coordinate explicit
balance reconciliation before normal user actions. The implementation therefore makes
`GET /balances` and `POST /time-off` more autonomous and keeps explicit batch sync as an
admin/support endpoint.

### Fail closed on every create-time HCM read issue

Rejected as the default policy for this take-home. The implementation hydrates missing
scopes from HCM, but if a cached scope already exists and the create-time HCM read is
temporarily unavailable, ReadyOn may still accept the request based on local balance. This
keeps the request-capture UX available while preserving authoritative enforcement at
approval time.

### Trust HCM only

Rejected because the prompt explicitly says HCM validation may not be guaranteed. Local
defensive balance checks are still required.

### Event-ledger batch ingestion

Rejected because the prompt describes batch sync as the full corpus of balances. A current
state snapshot is the simpler and better fit.

### Blindly trust webhook arrival order

Rejected because webhooks can arrive late, duplicated, or out of order. Version-aware
application gives the system a safe way to accept fast push updates without allowing older
HCM events to overwrite newer local state.

### Static pre-shared webhook secret without subscription

Rejected because HCM should not need to know each ReadyOn instance ahead of time. A
subscription flow allows ReadyOn to register its callback URL dynamically and receive a
subscription-specific signing secret from HCM.

### Non-idempotent HCM write operations

Rejected because ambiguous network failures can make ReadyOn retry a write whose remote
side effect already happened. The implementation now uses the ReadyOn request UUID as the
HCM idempotency key, scoped by mutation type, with a 72-hour retention window in HCM.

### Automatic internal retry loops for HCM write failures

Rejected for this take-home to avoid hiding long-running retry behavior inside a
synchronous request/response path. Instead, the service uses explicit `PENDING_SYNC`
status plus idempotent retry semantics so a manager or employee can retry the same
business action safely after the failure is surfaced.

### Separate employee and manager identity headers

Rejected because identity and roles scale better than maintaining multiple principal
headers. A single `X-User-Id` with `X-User-Roles` supports users who may eventually hold
multiple roles and keeps authorization policy separate from identity representation.

### Date conflict validation

Rejected as out of scope because the prompt never requires overlap validation and the main
problem being tested is balance consistency.

### Exhaustive malformed batch-row diagnostics

Rejected as a deeper robustness enhancement rather than a core take-home requirement. The
service handles malformed HCM responses at the request-contract level and reports partial
batch failures for rows that survive employee-scoped processing, but it does not attempt
full forensic reporting for every possible corrupt snapshot row shape.

### Independent verification of whether HCM itself is "correct"

Rejected because ReadyOn has no second source of truth for balances. The service can
defend itself against stale, unavailable, malformed, or contradictory HCM behavior, but
it cannot prove the absolute correctness of HCM balance values beyond reconciliation and
defensive validation patterns.

### Trust client-supplied identity headers directly

Rejected for production use unless a trusted upstream gateway strips and injects the
headers. In this take-home, the service assumes `X-User-Id` and `X-User-Roles` are
supplied by trusted infrastructure after authentication has already happened.
