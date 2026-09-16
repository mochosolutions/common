/**
 * The machine-readable error codes every Mocho backend shares.
 *
 * It is an interface rather than a union so an app can add its own codes by declaration-merging
 * the package root — no deep import needed, because TypeScript follows the `export *` alias:
 *
 * ```ts
 * declare module '@mocho/common' {
 *   interface ErrorCodeRegistry {
 *     SEAT_LIMIT_REACHED: true;
 *   }
 * }
 * ```
 *
 * `ErrorCode` then includes the app's codes everywhere, so an unregistered string passed as a
 * `code` is a compile error rather than a value the UI silently fails to match.
 *
 * The values are `true` purely as a placeholder; only the keys carry meaning.
 */
export interface ErrorCodeRegistry {
  BAD_REQUEST: true;
  VALIDATION_FAILED: true;
  UNAUTHORIZED: true;
  FORBIDDEN: true;
  NOT_FOUND: true;
  CONFLICT: true;
  GONE: true;
  RATE_LIMITED: true;
  BAD_GATEWAY: true;
  INTERNAL: true;
}

/** Every code currently registered. A closed union, so a typo in a `code` fails to compile. */
export type ErrorCode = keyof ErrorCodeRegistry;

/**
 * One entry in the `{ errors: [...] }` HTTP body. This shape IS the wire contract of every
 * consuming API — changing it is a breaking change shipped via npm.
 */
export interface ApiErrorItem {
  /** Human-readable text. Safe to show a user; never contains internals. */
  message: string;
  /** What the client branches on. Stable across message rewording and translation. */
  code: ErrorCode;
  /** Set only for a failure attributable to one input, so a form can render it under that field. */
  field?: string;
}

/**
 * Per-throw overrides.
 *
 * Named `CustomErrorOptions` rather than `ErrorOptions` because the latter is the name of the
 * built-in ES2022 `new Error(message, options)` type, and this one is exported from a barrel that
 * every Mocho backend imports.
 */
export interface CustomErrorOptions {
  /** Narrows the class default, e.g. a 403 thrown specifically as `FORBIDDEN` vs an app code. */
  code?: ErrorCode;
  /** The input this failure belongs to. */
  field?: string;
}

/**
 * The base every Mocho error extends, in this package and in the apps.
 *
 * The consuming `errorHandler` catches on `instanceof CustomError` and answers
 * `status(err.statusCode).send({ errors: err.serializeErrors() })`, so a subclass that escapes
 * this hierarchy silently degrades to a generic 500.
 */
export abstract class CustomError extends Error {
  /** The HTTP status the handler responds with. */
  abstract readonly statusCode: number;

  /** The class default unless a throw site overrode it. */
  readonly code: ErrorCode;

  readonly field?: string;

  /**
   * @param message Human-readable text; also becomes `Error.message`.
   * @param defaultCode The code this class stands for. Subclasses pass a literal.
   * @param options Per-throw overrides.
   */
  protected constructor(message: string, defaultCode: ErrorCode, options: CustomErrorOptions = {}) {
    super(message);

    this.code = options.code ?? defaultCode;
    this.field = options.field;

    // Restores the prototype the `new` expression asked for. Required because the ES5 compile
    // target makes `Error` subclassing lossy — without it `instanceof` fails and the handler
    // misses the error. `new.target` resolves to the MOST DERIVED constructor, so subclasses no
    // longer repeat this line, and it stays correct for a subclass of a subclass.
    Object.setPrototypeOf(this, new.target.prototype);
  }

  /**
   * The response body. Override only to return more than one item — see `ValidationFailedError`.
   */
  serializeErrors(): ApiErrorItem[] {
    return [
      this.field === undefined
        ? { message: this.message, code: this.code }
        : { message: this.message, code: this.code, field: this.field },
    ];
  }
}
