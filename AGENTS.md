# AGENTS.md

## Purpose

This repository is for a take-home implementation of the ReadyOn Time-Off Microservice.
Agents working in this repo must treat this document as the operating contract for design,
implementation, testing, and delivery.

The goal is to build a defensive backend service with NestJS and SQLite that manages
time-off requests while keeping local balances synchronized with an external Human Capital
Management (HCM) system that remains the source of truth.

## Product Context

ReadyOn is the primary interface where employees request time off and managers approve
or reject those requests. The HCM system, such as Workday or SAP, remains authoritative
for employment data and official time-off balances.

This creates a consistency problem:

- ReadyOn owns the request workflow.
- HCM owns the authoritative balances.
- HCM may be changed by other systems or external business events.

Examples of out-of-band HCM changes include:

- work anniversary balance grants
- yearly balance refreshes
- direct administrative updates outside ReadyOn

Agents must design and implement the service with the expectation that external systems are
unreliable and local state can become stale.

## Delivery Principles

Agents must optimize for:

- data integrity
- defensive validation
- reliability over convenience
- clear technical reasoning
- strong automated test coverage

The take-home explicitly favors agentic development. Treat tests and specifications as
first-class artifacts. Implementation should follow the TRD and the test suite, not the
other way around.

## Authentication Model

Authentication is assumed to happen upstream. ReadyOn does not perform login or token
validation locally.

Use a single authenticated principal plus role claims:

- `X-User-Id`
- `X-User-Roles`

Do not model employee and manager as separate identity headers.

Authorization expectations:

- employees create requests for themselves and read only their own balances
- employees read only their own requests
- managers approve and reject only requests for assigned employee/location scopes
- managers can review only request lists, request details, and balances for assigned scopes
- admins manage integration/bootstrap operations such as HCM webhook subscription setup
  and manual reconciliation operations, including manager assignments
- cancellation may be performed by the request-owning employee or a manager

For employee-scoped actions, assume the employee actor's `X-User-Id` matches the target
`employeeId`.

## System Ownership Model

The system is split into two responsibility domains.

### ReadyOn owns

- `TimeOffRequest` lifecycle
- local cached balances used for fast feedback
- API endpoints exposed by this microservice
- reconciliation workflows and error handling
- request history and auditability within this service

### HCM owns

- authoritative employment and balance data
- final source-of-truth balance values
- external validation when available
- real-time balance reads and writes
- batch balance snapshot exports

### Conflict precedence

When ReadyOn and HCM disagree, HCM wins for authoritative balance values. ReadyOn must
reconcile local cache accordingly and surface inconsistencies through errors, logs, or
reconciliation markers.

## Required Stack

- framework: NestJS
- database: SQLite
- API style: REST by default

GraphQL is not required for this take-home unless explicitly requested later.

## Domain Model

At minimum, the implementation must support these entities:

- `Employee`
- `Location`
- `Balance`
- `TimeOffRequest`
- `ManagerAssignment`

### Balance scope

Balances are scoped by `(employeeId, locationId)`.

Each balance record must support reconciliation metadata, such as one or more of:

- `updatedAt`
- `syncedAt`
- `version`
- `sourceVersion` as the latest HCM-applied version number
- freshness metadata such as `metadata.freshnessStatus`, `metadata.lastRefreshAttemptAt`,
  `metadata.lastRefreshError`, and `metadata.lastSuccessfulRefreshAt`

### Request model expectations

`TimeOffRequest` must be modeled as ReadyOn-owned workflow state and should support, at a
minimum:

- request identity
- employee identity
- location identity
- requested amount
- lifecycle status, including an explicit pending-synchronization state for ambiguous
  external write outcomes
- timestamps for auditing

## Explicit Non-Goals

The following are out of scope for this take-home unless the prompt is expanded later:

- date or time overlap conflict detection between requests
- calendar scheduling logic
- shift planning logic
- payroll calculations

Important: do not implement local date/time conflict validation in this system for this
take-home. The prompt does not make it a required business rule, and the design should stay
focused on balance integrity and synchronization.

## Core Functional Requirements

The service must manage the time-off request lifecycle and preserve balance integrity.

### Create request

On create:

- validate the requested amount against local cached balance
- hydrate the requested balance scope from HCM when the local cache is missing
- attempt best-effort HCM validation internally when cached data already exists
- reject invalid employee/location combinations
- reject insufficient local balance
- avoid assuming HCM validation will always catch every invalid case

Creating a request does not by itself require permanent balance mutation unless the chosen
workflow explicitly reserves balance at creation time. If the implementation reserves at a
different lifecycle stage, that behavior must be clearly documented in the TRD and tests.

### Approve request

On approval:

- validate the request is in an approvable state
- prevent duplicate approval
- ensure the manager is assigned to the request `(employeeId, locationId)` scope
- deduct local balance if it has not already been deducted
- push the mutation to HCM in real time
- handle HCM failure or inconsistency defensively
- move the request to `PENDING_SYNC` when a side-effecting HCM failure leaves the outcome
  unresolved
- if a later retry gets a definitive HCM business rejection, move the request back to
  `PENDING` instead of leaving it stuck in `PENDING_SYNC`

### Reject request

On rejection:

- validate the request is in a rejectable state
- ensure the manager is assigned to the request `(employeeId, locationId)` scope
- do not deduct balance
- keep request history intact

### Cancel request

On cancellation:

- validate the request is in a cancelable state
- if the actor is a manager, ensure the manager is assigned to the request
  `(employeeId, locationId)` scope
- restore balance only if balance was previously deducted
- synchronize the reversal with HCM when required by the workflow
- make repeated cancellation safe through idempotency or explicit state rejection
- use `PENDING_SYNC` for ambiguous external cancellation outcomes so the same operation
  can be retried safely
- if a later retry gets a definitive HCM business rejection, move the request back to
  `APPROVED` instead of leaving it stuck in `PENDING_SYNC`

## Defensive Validation Rules

Agents must assume HCM validation may be incomplete, inconsistent, or unavailable.

The service must:

- check local balance before accepting or approving requests
- call HCM real-time validation or mutation APIs when available
- fail safely when external validation is unavailable
- preserve a consistent local state during partial failures
- record enough state to reconcile later

Agents must never treat a successful local check as proof that the authoritative HCM
balance agrees.

## HCM Integration Contract

The take-home assumes two HCM integration modes.

### 1. Real-time API

Used for:

- reading current balance for a specific employee/location
- validating a requested deduction
- pushing time-off balance mutations to HCM
- receiving versioned HCM webhook updates for near-real-time balance changes

Important:

- HCM may reject insufficient balance or invalid dimensions
- HCM may be unavailable
- HCM may return incomplete or inconsistent validation
- ReadyOn must still perform defensive local checks
- the frontend should not need to pick a validation mode for create requests
- approve and cancel mutations must send the ReadyOn request UUID to HCM
- HCM should treat `operation + requestId` as an idempotency key
- HCM should retain successful idempotency records for 72 hours to make retries safe

### 2. Batch sync API

Used for:

- periodic reconciliation
- refreshing local cached balances from HCM
- detecting drift caused by out-of-band updates

The batch endpoint must be treated as a balance snapshot feed, not a request history feed
and not an event ledger.

Expected batch shape:

- one record per authoritative balance scope
- keyed by `employeeId` and `locationId`
- includes the current balance value
- includes sync metadata such as `updatedAt` or version fields

Illustrative shape:

```json
[
  {
    "employeeId": "E1",
    "locationId": "L1",
    "balance": 10,
    "updatedAt": "2026-04-10T12:00:00Z"
  }
]
```

The batch endpoint is not expected to return:

- request history
- individual approval events
- ledger-style balance deltas

ReadyOn must store its own request history locally.

### Webhook ordering rule

If HCM balance webhooks are used, each webhook payload must include a monotonic
`sourceVersion`. ReadyOn must only apply a webhook update when the incoming
`sourceVersion` is newer than the currently stored version for the same
`(employeeId, locationId)` scope. Older or duplicate versions must be ignored.

### Webhook trust rule

Webhook usage must follow a subscription model. ReadyOn creates the webhook subscription
in HCM, HCM returns a subscription identifier and signing secret, and ReadyOn stores both.
Incoming webhook requests must be authenticated with that secret before their payload is
trusted. Do not assume a public webhook endpoint is safe without signature verification.

## Reconciliation Strategy

Agents must document and implement a reconciliation strategy in which HCM is authoritative
for balance values.

The implementation may support one or more of the following reconciliation behaviors:

- override local cached balance with HCM balance
- merge only when a documented rule applies
- flag inconsistencies for operational review

The chosen strategy must be explicit in the TRD, and tests must prove its behavior.

At minimum, the implementation must correctly handle:

- stale local balance cache
- external balance increases
- external balance decreases
- partial sync failure
- retry-safe reconciliation behavior

## Public API Expectations

The service must expose REST endpoints equivalent to the following:

- `GET /time-off`
- `GET /time-off/:id`
- `POST /time-off`
- `POST /time-off/:id/approve`
- `POST /time-off/:id/reject`
- `POST /time-off/:id/cancel`
- `GET /balances`
- `POST /balances/sync`
- `POST /manager-assignments`
- `POST /integrations/hcm/webhook-subscriptions`
- `POST /webhooks/hcm/balances`

Authorization note:

- `GET /balances`, `GET /time-off`, `GET /time-off/:id`, and the time-off mutation
  endpoints are the product-facing API surface the frontend should consume
- manager-facing request and balance access must be filtered by explicit admin-managed
  `(employeeId, locationId)` assignments
- `GET /balances` should be allowed to return cached data with explicit stale/fresh
  metadata so the frontend can choose between availability and strict freshness messaging
- `POST /balances/sync` is an admin/support reconciliation endpoint, not a normal
  employee-facing workflow action
- `POST /balances/sync` exists intentionally as a bulk repair/safety-net mechanism for
  webhook outages, incident recovery, and reconciliation of stale balances that normal
  user traffic may not touch
- `POST /manager-assignments` is an admin-only bootstrap/authorization endpoint used to
  define which employee/location scopes a manager may review or act on
- `POST /integrations/hcm/webhook-subscriptions` is an admin-only integration endpoint,
  not a normal employee or manager workflow action

The TRD must define request and response contracts for these endpoints, including:

- required fields
- validation rules
- status transitions
- error behavior
- idempotency expectations

## Reliability and Operational Requirements

The service must be designed for:

- idempotent or safely rejected repeated mutations
- fault tolerance under HCM outages
- explicit logging around sync and reconciliation
- clear error reporting
- safe handling of partial failures

Consistency is more important than performance in this take-home.

## Testing Requirements

Tests are the primary measure of quality for this assignment.

The implementation must include a robust automated test suite with coverage evidence.

### Required test categories

- unit tests for business rules and status transitions
- unit tests for balance validation logic
- integration tests for NestJS APIs and SQLite persistence
- contract tests for HCM real-time API behavior
- contract tests for batch sync behavior
- end-to-end tests for full request lifecycle scenarios

### HCM mocking requirements

Agents must implement mock HCM behavior capable of simulating:

- successful real-time balance reads
- successful balance deductions and reversals
- insufficient balance failures
- invalid employee/location combinations
- network or service unavailability
- malformed or invalid responses
- inconsistent balances
- batch snapshot responses across multiple employees and locations

### Required edge cases

At minimum, the tests must cover:

- insufficient balance
- HCM unavailable during validation
- HCM unavailable during mutation
- stale local balance cache
- double approval attempts
- repeated cancellation attempts
- partial sync failures
- idempotent retry handling
- reconciliation after anniversary grants
- reconciliation after yearly resets
- disagreement between local balance and HCM balance

## Technical Requirements Document

The repository deliverables must include a TRD that covers:

- system design
- data model
- API contracts
- request lifecycle rules
- sync strategy
- reconciliation strategy
- failure scenarios
- tradeoffs and alternatives considered

The TRD must clearly call out that date/time overlap validation is out of scope for this
take-home unless later requirements add it.

## Final Deliverables

The completed take-home submission must include:

- the TRD
- the NestJS codebase
- SQLite-backed persistence
- mock HCM endpoints or equivalent mock services
- automated tests
- proof of coverage
- a GitHub repository containing the work

## Agent Operating Instructions

When implementing in this repo, agents should:

- default to defensive behavior instead of optimistic assumptions
- preserve balance integrity ahead of user convenience
- write tests for edge cases before or alongside implementation
- document assumptions when the prompt leaves room for interpretation
- keep the system focused on balance lifecycle and synchronization

When the prompt is ambiguous, prefer interpretations that strengthen:

- correctness
- observability
- regression safety

Do not expand scope into calendar conflict logic unless a future requirement explicitly asks
for it.
