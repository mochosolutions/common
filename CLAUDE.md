# `@mocho/common` — Shared Backend Contracts & Utilities

> Project standards for the `@mocho/common` package. These inherit the org-wide
> standards in `mocho-solutions-home/CLAUDE.md` (Airbnb TypeScript, Clean Code,
> no `any`/`as`/`!`, typed errors, DI) and add only what is specific to this
> package — they do not repeat them. New and changed code follows these rules
> even where the existing legacy code does not; flag inconsistencies, don't
> replicate old patterns.

**This is the canonical description of the package's export surface. If you are
looking for where an error class or `LoggerPort` lives — it is here, not in the
consuming app.** The absence of this file is the documented root cause of a real
bug: `mocho-solutions-api`'s own docs attributed `BadRequestError` to its local
`src/shared/errors`, and someone concluded the class did not exist.
`BadRequestError` comes from **this package**.

---

## Package identity (what this package IS / IS NOT)

`@mocho/common` is the **backend-side shared kernel** for Mocho Node apps: the
HTTP error hierarchy that every API's error envelope is built on, the
`LoggerPort` contract + Winston logger factory, and the `DomainEvent` taxonomy.
It is plain TypeScript compiled with `tsc` to CommonJS.

It IS:
- The **single source of truth for `CustomError`**, the `ErrorCode` vocabulary,
  and the `{ errors: [...] }` HTTP error envelope. Every app-local error class
  extends `CustomError` from here.
- The home of the framework-free **ports** shared across apps (`LoggerPort`,
  `EventDispatcherPort`, `EventHandler`, `DomainEvent`).
- **Framework-free as of 3.0.0.** Its only runtime dependencies are `winston`,
  `winston-cloudwatch` and the one AWS SDK v3 client it needs (`@aws-sdk/client-cloudwatch-logs`, since
  3.1.0; before that `winston-aws-cloudwatch` pulled in the whole aws-sdk v2). No express, no amqplib, no redis.

It IS NOT:
- A home for app domain logic, Prisma, org/tenant rules, or route handlers.
- HTTP middleware. 3.0.0 deleted every Express middleware — an app owns its own
  `errorHandler` and auth guards.
- Auth/session — that is `@mocho/auth-core` / `@mocho/auth-cognito`.
- Frontend — that is `@mocho/ui`.

### What belongs here vs. stays local to an app

| Put it here | Keep it in the app |
|---|---|
| An error class **every** Mocho backend needs (the generic status codes) | An error class encoding app-specific semantics (`OrgSuspendedError`, `SeatLimitReachedError`, `LastAdminError`) |
| A port/interface two or more apps implement | The adapter implementing it |
| A pure, dependency-free utility with no app vocabulary | Anything that reads app config, schema, or domain enums |

Prefer local until a **second** app needs it. Every symbol here is a versioned
npm release away from its consumers, so promoting something makes it slow to
change. `mocho-solutions-api/src/shared/errors/commonErrors.ts` is the
sanctioned pattern for app-local errors: it imports `CustomError` from here and
declares its own subclasses.

---

## How consumers import

**Single entry point — the package root. There are no subpath exports.**

```ts
import { BadRequestError, CustomError, NotFoundError } from '@mocho/common';
import type { DomainEvent, ErrorCode, LoggerPort } from '@mocho/common';
```

`package.json` declares only `main: ./build/index.js` + `types:
./build/index.d.ts` (no `exports` map), so deep paths technically resolve. **Do
not use them** — if a symbol is not re-exported from `src/index.ts` it is not
public API. That includes extending `ErrorCodeRegistry`: augment the package
root, not the file (see below).

Local development against unpublished changes uses a `file:` link
(`"@mocho/common": "file:../../mocho-common"`) resolved against the **built
`build/` output** — run `npm run build` here after every change or the consumer
sees stale code. Revert to the versioned dep before shipping.

---

## ⚠ The error hierarchy (read this before writing any error)

All errors extend the abstract `CustomError`. An app's `errorHandler` responds
`res.status(err.statusCode).send({ errors: err.serializeErrors() })`, so
`serializeErrors()` **is** the API's 4xx/5xx response body.

```ts
export abstract class CustomError extends Error {
  abstract readonly statusCode: number;
  readonly code: ErrorCode;
  readonly field?: string;
  protected constructor(message: string, defaultCode: ErrorCode, options?: CustomErrorOptions);
  serializeErrors(): ApiErrorItem[];
}
```

The response body of a single-item error:

```jsonc
{ "errors": [{ "message": "Post abc-123 not found", "code": "NOT_FOUND" }] }
```

`field` is present only when the throw site supplied one.

| Class | `statusCode` | Default `code` | Constructor |
|---|---|---|---|
| `CustomError` | abstract | — | `protected (message, defaultCode, options?)` |
| `BadRequestError` | `400` | `BAD_REQUEST` | `(message, options?)` — message **required** |
| `ValidationFailedError` | `400` | `VALIDATION_FAILED` | `(failures: ValidationFailure[], code?)` |
| `UnauthorizedError` | `401` | `UNAUTHORIZED` | `(message = 'Authentication required', options?)` |
| `ForbiddenError` | `403` | `FORBIDDEN` | `(message = 'Not allowed', options?)` |
| `NotFoundError` | `404` | `NOT_FOUND` | `(message = 'Not Found', options?)` |
| `ConflictError` | `409` | `CONFLICT` | `(message, options?)` — message **required** |
| `GoneError` | `410` | `GONE` | `(message, options?)` — message **required** |
| `TooManyRequestsError` | `429` | `RATE_LIMITED` | `(message, options?)` — message **required** |
| `InternalServerError` | `500` | `INTERNAL` | `(message = 'Something went wrong', options?)` |
| `DatabaseConnectionError` | `500` | `INTERNAL` | `()` — no args |
| `RedisDatabaseConnectionError` | `500` | `INTERNAL` | `()` — no args |
| `BadGatewayError` | `502` | `BAD_GATEWAY` | `(message, options?)` — message **required** |

`CustomErrorOptions` is `{ code?: ErrorCode; field?: string }` — per-throw
overrides. `code` narrows the class default; `field` attaches the failure to one
input so a form can render it in place.

Notes:

- **`ValidationFailedError` is the only error that serialises more than one
  item** — one per invalid field, so a form gets every mistake in a single 400.
  It is the model to copy if another multi-item error is ever needed. Given an
  **empty** failure list it falls back to a single generic item rather than an
  empty array: `{ "errors": [] }` is a 400 a client cannot render and a log
  cannot explain, so the envelope always carries at least one readable entry.
- **Subclasses no longer write `Object.setPrototypeOf`.** The base calls
  `Object.setPrototypeOf(this, new.target.prototype)`, which resolves to the most
  derived constructor and therefore fixes a subclass of a subclass too. The
  prototype fix is still load-bearing — the ES5 target makes `Error` subclassing
  lossy without it — it just lives in exactly one place now.
- **A subclass must not redeclare `code`.** It is a `readonly` property of the
  base; pass a default up through `super(message, 'X')` instead.
- **Adding a code** means adding a key to `ErrorCodeRegistry` — here for a code
  every backend needs, or in the app for its own:

  ```ts
  declare module '@mocho/common' {
    interface ErrorCodeRegistry {
      SEAT_LIMIT_REACHED: true;
    }
  }
  ```

  Augmenting the package root merges correctly even though `src/index.ts` only
  re-exports the interface — TypeScript follows the `export *` alias to the
  declaring module. Verified against the built `.d.ts` under TS 4.9, with a
  control proving an unregistered code is otherwise rejected; the deep path
  `'@mocho/common/build/errors/customError'` also works, but there is no reason
  to reach for it.

---

## Complete export surface

Everything below is re-exported from `src/index.ts`, and
`docs/exports.json` is generated from the emitted `.d.ts` on every build — it,
not this list, is the machine-checkable truth. Anything in `src/` **not** listed
here is not public API.

### Errors — `src/errors/`

Classes: `CustomError`, `BadRequestError`, `ValidationFailedError`,
`UnauthorizedError`, `ForbiddenError`, `NotFoundError`, `ConflictError`,
`GoneError`, `TooManyRequestsError`, `InternalServerError`, `BadGatewayError`,
`DatabaseConnectionError`, `RedisDatabaseConnectionError` — see the table above.

Types: `ErrorCode`, `ErrorCodeRegistry`, `ApiErrorItem`, `CustomErrorOptions`,
`ValidationFailure`.

`CustomErrorOptions` is deliberately not called `ErrorOptions`: that is the name
of the built-in ES2022 `new Error(message, options)` type, and this one is
exported from a barrel every Mocho backend imports.

### Logging — `src/logging/`

| Export | Signature | When to use |
|---|---|---|
| `LoggerPort` | `interface { info(msg, meta?); warn(msg, meta?); error(msg, meta?) }` | **The type you depend on.** Services take `deps: { logger: LoggerPort }`. No `debug`. |
| `Logger` | `interface extends LoggerPort { debug(msg, meta?) }` | The Winston-backed shape returned by the factory; use when you genuinely need `debug`. |
| `LogMeta` | `type Record<string, unknown>` | Metadata bag on any log call. |
| `LoggerConfig` | `{ level?, appName?, environment?, cloudwatchLogGroup?, awsRegion?, labels? }` | Input to `createLogger`. |
| `DEFAULT_LOGGER_CONFIG` | `Required<LoggerConfig>` | Defaults: `info` / `mocho-api` / `development` / `''` / `us-east-1` / `{}`. |
| `createLogger` | `(config?: LoggerConfig) => Logger` | **Composition root only.** Console transport always; CloudWatch transport added only when `environment === 'production'` **and** `cloudwatchLogGroup` is set; it never creates the log group, and each line is the JSON from `src/logging/cloudwatch-line.ts`, whose top-level `level`/`message` fields the apps' CloudWatch alarms match on. Pretty console in dev, JSON in prod. |
| `createChildLogger` | `(parent: Logger, defaultMeta: Record<string, unknown>) => Logger` | Request-scoped logging with a correlation ID. Uses Winston's `child()` when present, else wraps with merged meta. |

`createLogger` / `createChildLogger` are declared with `function`, not the
arrow-export convention, and `createChildLogger` contains a `as winston.Logger`
cast — both legacy. Do not copy the style; fix them when the file is next
touched for its own reasons.

### Events — `src/events/domain-event.ts`

| Export | Signature |
|---|---|
| `DomainEvent` | `interface { type: string; occurredAt: Date; correlationId?: string; organizationId: string }` — tenant-scoped; `organizationId` is required |
| `BaseDomainEvent` | `type` alias of `DomainEvent` |
| `SystemEvent` | `interface { type; occurredAt; correlationId?; isSystemEvent?: true }` — non-tenant-scoped |
| `isDomainEvent` | `(event: DomainEvent \| SystemEvent) => event is DomainEvent` |
| `EventHandler<T = DomainEvent>` | `{ handlerName: string; handles: string[]; handle: (event: T) => Promise<void> }` |
| `EventDispatcherPort` | `{ dispatch(e: DomainEvent): Promise<void>; dispatchAll(e: DomainEvent[]): Promise<void[]> }` |

There is deliberately **no generic `payload` field** — concrete events declare
their own payload shape.

---

## What 3.0.0 deleted

A major release, and the legacy surface went with it. None of the following had a
single importer in `mocho-solutions-api`, which was verified by grep before
deletion:

- **All Express middleware** — `errorHandler`, `currentUser` + `UserPayload` (and
  its `Express.Request` global augmentation), `requireAuth`, `validateRequest`,
  `file-upload`, and the three commented-out role guards. Apps own these; the API
  already had its own `errorHandler`.
- **The RabbitMQ transport** — `RabbitMQWrapper`, `getRabbitMQWrapper`,
  `Publisher`, `Listener`, `Subjects`, `Event` + the `Job*Event` types,
  `RateLimiter`, plus the never-exported `MiddlewareManager` and
  `TenantConfigManager`.
- **All of `src/utils/`** — the Square catalog helpers, the S3 helpers,
  `makeRequestsInBatches`, the JSON file helpers, and `redisClient` (a
  module-level singleton reading `process.env`, exactly what this file's own
  rules forbid).
- **`src/validators.ts`** — unreachable; never re-exported from `index.ts`.
- **`src/types/index.ts`** — Square-era app-domain vocabulary; the cautionary
  example this file used to point at.
- **`NotAuthorizedError`** — superseded by `UnauthorizedError` (same 401, and it
  no longer hard-codes a body that disagreed with its own `Error.message`).

Consequently `dependencies` dropped from sixteen packages to two. If you are
tempted to add one back, that is the signal the code belongs in an app instead.

### Migrating an app to 3.0.0

- Every serialized item now carries `code`. Additive to the body, and the point
  of the release — clients should branch on `code`, not on `message` text.
- App-local subclasses must pass a code: `super(message)` →
  `super(message, 'FORBIDDEN')`, and must drop any `code` property of their own.
- `new NotFoundError()` now reports `'Not Found'` as `Error.message`; it was
  `'Route not found'` while serialising `'Not Found'`. One string now, in both
  places.
- Replace `NotAuthorizedError` with `UnauthorizedError`.
- An app-local `ForbiddenError` / `ConflictError` / `InternalServerError` mirror
  can now be deleted in favour of the shared one — check the serialized shape
  first, since the shared classes always include `code`.

---

## Gotchas (verified against source — save yourself the debugging)

- **`ES5` compile target.** This is why the base needs `Object.setPrototypeOf`.
  It also means downlevelled iteration semantics — don't assume ES2015+ runtime
  behaviour from the emitted output.
- **`new.target` under ES5** is downlevelled by TypeScript to a `this.constructor`
  check, which works here because the `__extends` helper sets
  `d.prototype.constructor = d`. The `instanceof`-through-two-levels test in
  `src/errors/__tests__/errors.test.ts` is what proves it at runtime; keep it.
- **Class field initialisation order.** `readonly statusCode = 404` is assigned
  *after* `super()` returns, so the base constructor must never read a subclass
  field. It currently does not — don't make it.
- **`src/__tests__/importSideEffects.test.ts` guards the barrel** against
  regaining a module-load side effect. The RabbitMQ singleton that registered
  `SIGINT`/`SIGTERM` handlers in every consuming process is gone entirely as of
  3.0.0, but the guard stays cheap and the rule it enforces still holds.
- **File naming is mixed.** `src/errors/` was renamed to camelCase in 3.0.0 to
  match the org standard; `events/domain-event.ts` and `logging/create-logger.ts`
  are still kebab-case because nothing needed to touch them. Rename them the next
  time they change for their own reasons — not as a drive-by.

---

## Build & release

```bash
npm test        # jest (ts-jest, node env) → src/**/__tests__/**/*.test.ts
npm run build   # del ./build/* && tsc && node scripts/generateExportManifest.cjs
npm run pub     # npm test && npm run build && npm publish
```

- `files: ["build/**/*", "docs/exports.json"]` — the compiled output plus the
  generated manifest ship.
- `npm run build` regenerates `docs/exports.json` from the emitted `.d.ts`. It is
  committed, so a diff there is the review signal that the public surface moved.
  Each entry carries `name`, `kind` and `typeOnly`, plus what the symbol's own
  JSDoc says: a one-line `summary` (its first sentence), an optional `useWhen`
  from an `@useWhen` tag, a `status` of `stable` or `deprecated`, and
  `replacedBy` — an explicit `@replacedBy`, else read out of
  `@deprecated Use \`X\` instead`. Write the first sentence of a doc comment so
  it stands alone; it is what a reader choosing between exports sees.
- `publishConfig.registry` points at **AWS CodeArtifact**
  (`mocho-127168571259.d.codeartifact.us-east-1.amazonaws.com/npm/mocho/`), not
  public npm. Auth is a short-lived token in `CODEARTIFACT_AUTH_TOKEN`, expanded
  by `.npmrc` at runtime (copy `.npmrc.example` → `.npmrc`, which is gitignored).
  Mint one from `mocho-solutions-home` with `eval "$(make ca-token)"`.
- Bump the version and update consumers' `package.json` whenever the public
  surface changes. Current: **3.0.0** (2.1.0 was the last 2.x; the `NotFoundError`
  message fix shipped in it).

### ⚠ Minimal test coverage, and no lint gate at all

Coverage is **the error classes and the import-side-effect guard, and nothing
else**. There is still **no `lint`, no ESLint config, and no `check-ts` script**.
`tsc` under `strict: true` (with `skipLibCheck` on) plus those two suites is the
entire automated safety net.

Consequences you must work around:
- Verify behavioural changes by building and exercising them from a consuming app
  — a green `npm run build` proves only that it compiled.
- Any change to the error hierarchy is a change to every Mocho API's HTTP
  contract. Run the consuming app's tests before publishing.
- Add tests alongside anything you touch — the error suite is the pattern to
  follow. Style rules are unenforced here, so apply the org standards by hand.

---

## STOP / NEVER (package-specific, on top of the global triggers)

- NEVER add a **module-load side effect** — no singletons constructed at import,
  no `process.on(...)`, no `dotenv.config()`, no `process.env` reads outside a
  function body. Export factories; let the app's composition root wire them.
- NEVER add an error subclass without an explicit `statusCode`, a default
  `ErrorCode` passed to `super`, and — if it needs a non-default body — a
  `serializeErrors()`. Do **not** add a `setPrototypeOf` line; the base owns that.
- NEVER change an existing error's `statusCode`, `code`, or `serializeErrors()`
  output without checking every consumer — that is an API contract change,
  shipped via npm, with no consumer test to catch it here.
- NEVER add a symbol to `src/` and forget `src/index.ts`. The unreachable code
  this rule was written for is gone as of 3.0.0; keep it that way — the generated
  `docs/exports.json` will tell you.
- NEVER add app-domain vocabulary here (org/tenant rules, Prisma types, product
  nouns). The deleted `src/types/` is the cautionary example.
- NEVER use `console.*` — take a `LoggerPort`.
- NEVER add a runtime dependency without a hard argument for why every consuming
  backend needs it. The list is two packages long and should stay that way.
