# `@mocho/common` — Shared Backend Contracts & Utilities

> Project standards for the `@mocho/common` package. These inherit the org-wide
> standards in `mocho-solutions-home/CLAUDE.md` (Airbnb TypeScript, Clean Code,
> no `any`/`as`/`!`, typed errors, DI) and add only what is specific to this
> package — they do not repeat them. New and changed code follows these rules
> even where the existing legacy code does not; flag inconsistencies, don't
> replicate old patterns.

**This is the canonical description of the package's export surface. If you are
looking for where an error class, an Express middleware, or `LoggerPort` lives —
it is here, not in the consuming app.** The absence of this file is the
documented root cause of a real bug: `mocho-solutions-api`'s own docs attributed
`BadRequestError` to its local `src/shared/errors`, and someone concluded the
class did not exist. `BadRequestError` comes from **this package**.

---

## Package identity (what this package IS / IS NOT)

`@mocho/common` is the **backend-side shared kernel** for Mocho Node/Express
apps: the HTTP error hierarchy that the API's error envelope is built on, the
Express middlewares that consume it, the `LoggerPort` contract + Winston logger
factory, and the `DomainEvent` taxonomy. It is plain TypeScript compiled with
`tsc` to CommonJS.

It IS:
- The **single source of truth for `CustomError`** and the `{ errors: [...] }`
  HTTP error envelope. Every app-local error class extends `CustomError` from
  here.
- The home of the framework-free **ports** shared across apps (`LoggerPort`,
  `EventDispatcherPort`, `EventHandler`, `DomainEvent`).
- Framework-light but **not framework-free**: `express`, `amqplib`, `redis`,
  `winston`, `square`, and `@aws-sdk/client-s3` are hard runtime `dependencies`,
  not peers.

It IS NOT:
- A home for app domain logic, Prisma, org/tenant rules, or route handlers.
- Auth/session — that is `@mocho/auth-core` / `@mocho/auth-cognito`.
- Frontend — that is `@mocho/ui`.

### What belongs here vs. stays local to an app

| Put it here | Keep it in the app |
|---|---|
| An error class **every** Mocho backend needs (400/401/404/500 generics) | An error class encoding app-specific semantics (`OrgSuspendedError`, `SeatLimitReachedError`, `LastAdminError`) |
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
import { BadRequestError, CustomError, errorHandler } from '@mocho/common';
import type { LoggerPort, DomainEvent } from '@mocho/common';
```

`package.json` declares only `main: ./build/index.js` + `types:
./build/index.d.ts` (no `exports` map), so deep paths like
`@mocho/common/build/validators` technically resolve. **Do not use them** — if a
symbol is not re-exported from `src/index.ts` it is not public API.

Local development against unpublished changes uses a `file:` link
(`"@mocho/common": "file:../../mocho-common"`) resolved against the **built
`build/` output** — run `npm run build` here after every change or the consumer
sees stale code. Revert to the versioned dep before shipping.

---

## ⚠ The error hierarchy (read this before writing any error)

All errors extend the abstract `CustomError`. The Express `errorHandler`
responds `res.status(err.statusCode).send({ errors: err.serializeErrors() })`,
so `serializeErrors()` **is** the API's 4xx/5xx response body.

```ts
export abstract class CustomError extends Error {
  abstract statusCode: number;
  constructor(message: string);
  abstract serializeErrors(): { message: string; field?: string }[];
}
```

| Class | `statusCode` | Constructor | `serializeErrors()` returns |
|---|---|---|---|
| `CustomError` | abstract | `(message: string)` | abstract |
| `BadRequestError` | `400` | `(message: string)` — **required**, exposed as public `message` | `[{ message: this.message }]` |
| `NotAuthorizedError` | `401` | `()` — **no args**; `super('Not Authorized')` | `[{ message: 'Not authorized' }]` — hard-coded, lowercase `a` |
| `NotFoundError` | `404` | `(detail?: string)` — **optional**; `super(detail ?? 'Route not found')` | `[{ message: detail ?? 'Not Found' }]` — **see warning below: published 1.1.0 still discards it** |
| `DatabaseConnectionError` | `500` | `()` — no args; `super('Error connecting to db')` | `[{ message: 'Error connecting to database' }]` (from the `reason` field) |
| `RedisDatabaseConnectionError` | `500` | `()` — no args; `super('Error connecting to db')` | `[{ message: 'Error connecting to redis database' }]` |

Notes:
- `RedisDatabaseConnectionError` lives in `errors/database-connection-error.ts`
  alongside `DatabaseConnectionError`. It is thrown internally by
  `redisClient.getInstance()`.
- There is **no 403, no 409, and no 422** error class here. Apps that need them
  declare their own subclass of `CustomError` (see `commonErrors.ts` in the API).
- Every subclass calls `Object.setPrototypeOf(this, X.prototype)` — required for
  `instanceof` to survive the ES5 compile target. **Any new subclass must do the
  same**, or `errorHandler`'s `err instanceof CustomError` check will miss it and
  the response will silently degrade to a generic 500.
- `RequestValidationError` was **deleted in 2.1.0**. The file existed with its
  entire class body commented out, and `index.ts` re-exported it — so importing
  the name yielded `undefined`. Nothing could have consumed it. Apps needing one
  declare their own (see `RequestValidationError` in the API's `src/shared/errors`).

### ⚠ `NotFoundError` — in flight; source and published package disagree

`NotFoundError` accepts **at most one** argument. It has never taken an
entity + id pair:

```ts
throw new NotFoundError('Post', id);   // does NOT compile — never has

throw new NotFoundError();             // → 404 { "errors": [{ "message": "Not Found" }] }
throw new NotFoundError('Post abc-123 not found');
//                                     // → 404 with that message — SOURCE ONLY, see below
```

**Historic behaviour, and still what every consumer sees today:** the
constructor took **no arguments**, `super()` was fixed at `'Route not found'`,
and `serializeErrors()` ignored it entirely, always returning `'Not Found'`. Any
per-entity context was **lost**. That is why `mocho-solutions-api` mirrors its
own `NotFoundError` locally in `src/shared/errors/commonErrors.ts` — a
`CustomError` subclass with `constructor(public message: string)` that
serialises the real message. The mirror's own comment says exactly this. Two
classes named `NotFoundError` are therefore in play in that app; **check the
import path before assuming which one you have.**

**The fix (Phase 1.1 of `mocho-solutions-home/docs/SHARED-LIBRARY-DISCOVERY-PLAN.md`)
is present in `src/` but is NOT yet released.** The constructor is now
`(detail?: string)`, storing `detail` in a private field separate from
`Error.message` and serialising `detail ?? 'Not Found'`, so arg-less callers are
byte-identical. Until a version above **1.1.0** is published to CodeArtifact and
consumers bump, apps installing `@mocho/common` still get the arg-less class and
a message passed there is silently discarded.

Still outstanding from that plan: migrating the API's ~18 production sites and
deleting the local mirror — one class, everywhere. **That migration changes 404
response bodies** wherever a message is supplied, so API contract tests and the
admin UI must be checked first. When it ships, delete this warning.

---

## Complete export surface

Everything below is re-exported from `src/index.ts`. Anything in `src/` **not**
listed here is not public API.

### Errors — `src/errors/`

See the table above. Exported: `CustomError`, `BadRequestError`,
`NotAuthorizedError`, `NotFoundError`, `DatabaseConnectionError`,
`RedisDatabaseConnectionError`.

### Middleware — `src/middlewares/`

| Export | Signature | When to use |
|---|---|---|
| `errorHandler` | `(err: Error, req, res, next) => void` | Mount **last**. Maps `CustomError` → `status(err.statusCode).send({ errors: err.serializeErrors() })`. Anything else falls through to `console.error` + **HTTP 500** `{ errors: [{ message: 'Something went wrong' }] }`. |
| `requireAuth` | `(req, res, next) => void` | Throws `NotAuthorizedError` when `req.currentUser` is absent. Requires `currentUser` (or an equivalent populator) to have run first. |
| `currentUser` | `(req, res, next) => void` | Verifies a Cognito RS256 JWT from the `authorization` header via JWKS and populates `req.currentUser`. **Never throws** — an invalid token just leaves `currentUser` unset. See gotchas: env-dependent at module load, and it `console.log`s. |
| `UserPayload` | `interface { id: string; email: string; sub: string; role: string }` | The shape attached to `req.currentUser`. The module also declares the `Express.Request.currentUser?` global augmentation — importing anything from this package brings that augmentation with it. |
| `validateRequest` | `(validatorName: string, validators: ValidatorMap) => (req, res, next) => Promise<void>` | Yup-style validation of `{ body, params }` with `stripUnknown`, assigning the validated body back to `req.body`. Throws a plain `Error` at **wiring time** if `validatorName` is missing from the map. See gotchas — its failure path is broken. |

`ValidatorMap` is `{ [key: string]: { validate(data, options?): Promise<any> } }`.

Not exported (all fully commented out in source, dead files): `requireRole`,
`requireAdmin`, `requireRoleOrOwner`. `middlewares/file-upload.ts` (the multer
`uploadFile` instance) is real code but is **not** re-exported from `index.ts`.

### Logging — `src/logging/`

| Export | Signature | When to use |
|---|---|---|
| `LoggerPort` | `interface { info(msg, meta?); warn(msg, meta?); error(msg, meta?) }` | **The type you depend on.** Services take `deps: { logger: LoggerPort }`. No `debug`. |
| `Logger` | `interface extends LoggerPort { debug(msg, meta?) }` | The Winston-backed shape returned by the factory; use when you genuinely need `debug`. |
| `LogMeta` | `type Record<string, unknown>` | Metadata bag on any log call. |
| `LoggerConfig` | `{ level?, appName?, environment?, cloudwatchLogGroup?, awsRegion?, labels? }` | Input to `createLogger`. |
| `DEFAULT_LOGGER_CONFIG` | `Required<LoggerConfig>` | Defaults: `info` / `mocho-api` / `development` / `''` / `us-east-1` / `{}`. |
| `createLogger` | `(config?: LoggerConfig) => Logger` | **Composition root only.** Console transport always; CloudWatch transport added only when `environment === 'production'` **and** `cloudwatchLogGroup` is set. Pretty console in dev, JSON in prod. |
| `createChildLogger` | `(parent: Logger, defaultMeta: Record<string, unknown>) => Logger` | Request-scoped logging with a correlation ID. Uses Winston's `child()` when present, else wraps with merged meta. |

`createLogger` / `createChildLogger` are declared with `function`, not the
arrow-export convention — legacy; do not copy the style into new files.

### Events — `src/events/`

**Contracts (framework-free — prefer these):**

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

**RabbitMQ transport (legacy, hussle/Square-era — see gotchas before using):**

| Export | Signature |
|---|---|
| `Event` | `interface { subject: Subjects; data: any }` |
| `Subjects` | `enum` — `JobCreated \| JobProgress \| JobComplete \| JobFailed \| OrderCreated \| OrderCancelled`, values `'job:created'` etc. |
| `JobCreatedEvent`, `JobProgressEvent`, `JobCompleteEvent`, `JobFailedEvent` | `interface extends Event` with typed `data` |
| `ImageObj` | `interface { fileName; itemId; formattedName?; caption? }` |
| `Publisher<T extends Event>` | `abstract class`; `constructor(exchangeName: string, publishOptions?: Options.Publish)`; `abstract subject: string`; `publish(data: T['data']): Promise<void>` |
| `Listener<T extends Event>` | `abstract class`; `constructor(exchangeName: string, options?: { queueOptions?, consumeOptions? })`; `abstract subject`, `queueGroupName`, `onMessage(data, msg)`; `listen(): Promise<void>` (auto-acks) |
| `RabbitMQWrapper` | `class`; `constructor(config, urls)`; `connect()`, `close()`, `channel` getter (throws if not connected), `defaultQueueOptions`. Its constructor registers `SIGINT`/`SIGTERM` handlers that `process.exit()` — construct it only in a process that wants that |
| `getRabbitMQWrapper()` | Lazy accessor for the shared instance (exchange `event_bus_exchange`, URL `amqp://emerald-cdw-rabbitmq`). Constructs on **first call**, not at import. Replaced the `rabbitMQWrapper` singleton removed in 2.0.0 |
| `RateLimiter` | `class`; `checkAndThrottle(key: string, maxRequests: number): Promise<boolean>` (60s window via Redis `INCR`/`EXPIRE`), `resetThrottle(key: string): Promise<void>` |

Not exported: `MiddlewareManager` / `MiddlewareFn` (`events/MiddlewareManager.ts`)
and `tenantConfigManager` (`events/TenantConfigManager.ts`) — real code, absent
from `index.ts`, and `TenantConfigManager` still contains hard-coded
`tenantA`/`tenantB` placeholder config. Treat both as dead.

### Types — `src/types/index.ts`

`UploadStatus` (enum: `IN_PROGRESS` / `COMPLETED` / `FAILED`), `Image`,
`ImageJobData`, `ImageMatchObj`, `MatchedResult`, `UnmatchedItem`,
`NormalizedItems`, `NormalizedVariants`.

These are all **Square catalog / image-upload domain types** from an earlier
product. Only `UploadStatus` is used inside this package (by `JobProgressEvent`).
They are app-domain vocabulary that should never have been in a shared kernel —
do not add to them, and do not build on them in Mocho apps.

### Utilities — `src/utils/`

| Export | Signature | Notes |
|---|---|---|
| `redisClient` | `class` with **static** members: `connect(config?)`, `getInstance(config?): Promise<RedisClientType>`, `getRepository<T>(schema): Promise<Repository<T>>`, `ping(): Promise<boolean>` | Private-constructor singleton; reads `REDIS_URL` / `REDIS_PORT` / `REDIS_PASSWORD` from `process.env`. The `config` parameter is accepted but largely ignored — the env vars win. |
| `getS3Client` | `(region, accessKeyId, secretAccessKey) => S3Client` | Explicit static credentials only; no IAM-role path. |
| `listObjectNames` | `(bucketName: string, s3Client: S3Client) => Promise<ListObjectsCommandOutput>` | Uses the deprecated `ListObjects` (v1), unpaginated. |
| `s3Cleanup` | `(keysToRemove: string[], bucketName, s3Client) => Promise<string[] \| undefined>` | Misleading name — it **returns matching keys** and deletes nothing. |
| `uploadDataToS3` | `(bucketName, objectKey, data, s3Client) => Promise<PutObjectCommandOutput>` | JSON-stringifies `data`, `ContentType: application/json`. |
| `makeRequestsInBatches` | `({ arr, batchSize, batchDelay, asyncFunc, funcArgs?, maxRetries }) => Promise<{ responses: any[]; failedRequests: { item; retries }[] }>` | Batched fan-out with retry and randomised inter-batch delay. |
| `createJsonFile` | `(data: any, filePath: any) => Promise<void>` | Creates parent dirs. **Swallows all errors** (logs and returns). |
| `readFileAsync` | `(filePath: string) => Promise<any>` | Reads + `JSON.parse`. Throws a generic `Error` on failure. |
| `getUserClient`, `createUniqueUUID`, `processNumber`, `listCatalogItems`, `createCatalogObject`, `batchDeleteCatalog`, `deleteAllCatalogItems`, `uploadProductsToSquare`, `downloadImageAsBlob`, `uploadImageToSquare`, `normalizeName`, `updatedMatchImagesToItems` | `src/utils/squareCatalogHelper.ts` | Square POS catalog integration. **Unused by Mocho apps** — legacy from another product. Do not extend; do not import into new work. |

### Validators — `src/validators.ts`

**Not part of the public surface.** `src/index.ts` does not re-export it, so
`signinValidator` (a Yup `{ body: { email, password } }` schema) and the default
export are unreachable via `import ... from '@mocho/common'`. The file is
compiled to `build/validators.js` and is imported internally by
`validate-request.ts` — where the import is unused dead weight. Everything else
in the file is commented out. Apps supply their own `ValidatorMap` to
`validateRequest`.

---

## Gotchas (verified against source — save yourself the debugging)

- **The RabbitMQ import side effect is fixed as of 2.0.0.** `events/RabbitMQWrapper.ts`
  used to construct a `rabbitMQWrapper` singleton at import time, whose constructor
  registered `process.on('SIGINT')` / `process.on('SIGTERM')` handlers calling
  `process.exit()` — in every app that only wanted `BadRequestError`. The instance is
  now created on demand by `getRabbitMQWrapper()`. `src/__tests__/importSideEffects.test.ts`
  guards the regression: importing the root barrel must not add signal listeners.
- **`squareCatalogHelper.ts` calls `dotenv.config()` at module load**, also
  reached through the root barrel.
- **`currentUser` builds its JWKS client at module load** from `AWS_REGION` and
  `COGNITO_USER_POOL_ID`. It is also asynchronous (the `jwt.verify` callback
  form) and `console.log`s the header object and decoded payload on every
  request. Prefer `@mocho/auth-core`'s guards for new work.
- **`validateRequest`'s failure path is broken twice over.** On any validation
  failure it throws `new BadRequestError('Validation not working...')` — a
  placeholder message that discards the actual Yup error — and it throws from
  inside an `async` handler, which Express 4 does **not** route to `errorHandler`
  (it surfaces as an unhandled rejection). Do not adopt it in new routes without
  fixing both.
- **`errorHandler` still logs via `console.error`.** Routing it through
  `LoggerPort` would change the middleware's signature, so it is left alone;
  the unknown-error status itself was corrected to 500 in 2.1.0.
- **`console.*` is used throughout the legacy code** (`errorHandler`,
  `currentUser`, `Listener`, `Publisher`, `redisClient`, the S3 and JSON helpers)
  despite `LoggerPort` living in this same package. New code injects
  `LoggerPort`; clean up `console.*` in any file you touch.
- **`ES5` compile target.** This is why every error subclass needs
  `Object.setPrototypeOf`. It also means downlevelled iteration semantics —
  don't assume ES2015+ runtime behaviour from the emitted output.
- **The README's export list is incomplete.** Its error list was corrected in
  2.1.0, but it still omits `createLogger` and the `Logger` family. This file is
  authoritative; fix the README when you touch it.

---

## Build & release

```bash
npm test        # jest (ts-jest, node env) → src/**/__tests__/**/*.test.ts
npm run build   # del ./build/* && tsc  → build/ with .d.ts (declaration: true)
npm run pub     # npm test && npm run build && npm publish
```

- `files: ["build/**/*"]` — only the compiled output ships.
- `publishConfig.registry` points at **AWS CodeArtifact**
  (`mocho-127168571259.d.codeartifact.us-east-1.amazonaws.com/npm/mocho/`), not
  public npm. Auth is a short-lived token in `CODEARTIFACT_AUTH_TOKEN`, expanded
  by `.npmrc` at runtime (copy `.npmrc.example` → `.npmrc`, which is gitignored).
  Mint one from `mocho-solutions-home` with `eval "$(make ca-token)"`.
- Bump the version and update consumers' `package.json` whenever the public
  surface changes. Current: **1.1.0** — note that the `NotFoundError` fix in
  `src/` is **not** in the published 1.1.0 and needs a release before any app can
  rely on it.

### ⚠ Minimal test coverage, and no lint gate at all

Jest + ts-jest were added only alongside the `NotFoundError` fix, and coverage is
currently **the error classes and nothing else** (`src/errors/__tests__/`). There
is still **no `lint`, no ESLint config, and no `check-ts` script**. `tsc` under
`strict: true` (with `skipLibCheck` on) plus that one suite is the entire
automated safety net.

Consequences you must work around:
- Verify behavioural changes by building and exercising them from a consuming app
  — a green `npm run build` proves only that it compiled, and `npm test` covers
  almost none of this package.
- Any change to the error hierarchy is a change to every Mocho API's HTTP
  contract. Run the consuming app's tests before publishing.
- Add tests alongside anything you touch — the error suite is the pattern to
  follow. Style rules are unenforced here, so apply the org standards by hand.

---

## STOP / NEVER (package-specific, on top of the global triggers)

- NEVER add a **new module-load side effect** — no singletons constructed at
  import, no `process.on(...)`, no `dotenv.config()`, no `process.env` reads
  outside a function body. Export factories; let the app's composition root wire
  them.
- NEVER add an error subclass without `Object.setPrototypeOf(this, X.prototype)`
  and an explicit `serializeErrors()` — you will silently break `instanceof` and
  the response envelope.
- NEVER change an existing error's `statusCode` or `serializeErrors()` output
  without checking every consumer — that is an API contract change, shipped via
  npm, with no test to catch it.
- NEVER add a symbol to `src/` and forget `src/index.ts` — the package is
  littered with unreachable code (`validators.ts`, `MiddlewareManager`,
  `tenantConfigManager`, `uploadFile`) that exists but cannot be imported.
- NEVER add app-domain vocabulary here (org/tenant rules, Prisma types, product
  nouns). `src/types/` is the cautionary example.
- NEVER use `console.*` in new code — take a `LoggerPort`.
- NEVER build on the Square helpers or `src/types/` — they are legacy from
  another product and are candidates for deletion.
