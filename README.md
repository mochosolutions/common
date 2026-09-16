# @mocho/common

The backend-side shared kernel for Mocho Node apps: the typed HTTP error hierarchy every API's
error envelope is built on, the `LoggerPort` contract + Winston logger factory, and the
`DomainEvent` taxonomy. Plain TypeScript, compiled with `tsc` to CommonJS.

## Install

```bash
npm install @mocho/common
```

Everything is exported from the package root — there are no subpath exports:

```ts
import { NotFoundError } from '@mocho/common';
import type { DomainEvent, LoggerPort } from '@mocho/common';
```

## What's exported

### Errors (`src/errors`)

Every error extends `CustomError` and carries a `statusCode`, a machine-readable `code`, and a
`serializeErrors()` that IS the HTTP response body:

```jsonc
// 404, from `throw new NotFoundError('Post abc-123 not found')`
{ "errors": [{ "message": "Post abc-123 not found", "code": "NOT_FOUND" }] }
```

| Class | Status | Default `code` |
|---|---|---|
| `BadRequestError` | 400 | `BAD_REQUEST` |
| `ValidationFailedError` | 400 | `VALIDATION_FAILED` |
| `UnauthorizedError` | 401 | `UNAUTHORIZED` |
| `ForbiddenError` | 403 | `FORBIDDEN` |
| `NotFoundError` | 404 | `NOT_FOUND` |
| `ConflictError` | 409 | `CONFLICT` |
| `GoneError` | 410 | `GONE` |
| `TooManyRequestsError` | 429 | `RATE_LIMITED` |
| `InternalServerError` | 500 | `INTERNAL` |
| `DatabaseConnectionError`, `RedisDatabaseConnectionError` | 500 | `INTERNAL` |
| `BadGatewayError` | 502 | `BAD_GATEWAY` |

```ts
import { BadRequestError, ValidationFailedError } from '@mocho/common';

if (!title) {
  throw new BadRequestError('Title is required', { field: 'title' });
}

// The one error that returns several items — one per invalid field.
throw new ValidationFailedError([
  { field: 'email', message: 'Enter a valid email address' },
]);
```

Also exported: `CustomError`, `ErrorCode`, `ErrorCodeRegistry`, `ApiErrorItem`,
`CustomErrorOptions`, `ValidationFailure`.

### Events (`src/events`)

`DomainEvent`, `SystemEvent`, `BaseDomainEvent`, `isDomainEvent`, `EventHandler`,
`EventDispatcherPort` — the tenant-scoped domain-event taxonomy. Each concrete event declares its
own payload shape; there is no generic `payload` field by design.

### Logging (`src/logging`)

`LoggerPort` (the interface services depend on), `Logger`, `LogMeta`, `LoggerConfig`,
`DEFAULT_LOGGER_CONFIG`, `createLogger`, `createChildLogger`. Call the factories in the
composition root only; everywhere else, inject `LoggerPort`.

## Upgrading to 3.0.0

Breaking, in full:

- **Every serialized item now carries `code`.** Response bodies gain a field; clients that match
  on `message` should move to `code`.
- **`CustomError`'s constructor is now `(message, defaultCode, options?)`.** App-local subclasses
  must pass a code: `super(message)` → `super(message, 'FORBIDDEN')`.
- **Subclasses no longer need `Object.setPrototypeOf`** — the base does it via `new.target`, which
  also fixes a subclass of a subclass. Existing per-class lines are harmless but redundant.
- **A subclass must not redeclare `code`** — it is a `readonly` property of the base. Pass a
  default up instead.
- **`NotAuthorizedError` is gone** — use `UnauthorizedError` (same 401).
- **`NotFoundError()` with no argument now reports `'Not Found'` as `Error.message`**, matching
  what it serialises. It was `'Route not found'`.
- **Deleted entirely:** all Express middlewares (`errorHandler`, `currentUser`, `requireAuth`,
  `validateRequest`, the multer upload, the role guards), the RabbitMQ transport (`Publisher`,
  `Listener`, `RabbitMQWrapper`, `Subjects`, `RateLimiter`, the `Job*Event` types), the Square /
  S3 / Redis / JSON utilities, and the Square-era types in `src/types`. Apps own these now.

## Contributing / releasing

```bash
npm test        # jest — the error contract
npm run build   # tsc → build/, then regenerates docs/exports.json
npm run pub     # test + build + publish (CodeArtifact)
```

`docs/exports.json` is generated from the emitted `.d.ts` and ships with the package — it is the
authoritative export list, so keep this README's tables in step with it rather than the reverse.
