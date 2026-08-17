import { CustomError } from './custom-error';

export class NotFoundError extends CustomError {
  statusCode = 404;

  /**
   * Machine-readable discriminator, matching the convention the consuming APIs use on their own
   * error classes. Not serialised — it exists so a merged class is a strict superset of the local
   * mirrors it replaces, rather than silently narrowing them.
   */
  readonly code = 'NOT_FOUND';

  /**
   * Undefined when constructed without an argument. Kept separate from `Error.message` so the
   * no-argument form keeps serialising the generic `'Not Found'` body it always has, while a
   * supplied message reaches the response instead of being discarded.
   */
  private readonly detail?: string;

  /**
   * @param detail Optional entity-specific message, e.g. `Post abc-123 not found`. Omit it for
   * a generic 404, such as an unmatched route.
   */
  constructor(detail?: string) {
    super(detail ?? 'Route not found');

    this.detail = detail;

    Object.setPrototypeOf(this, NotFoundError.prototype);
  }

  serializeErrors() {
    return [{ message: this.detail ?? 'Not Found' }];
  }
}
