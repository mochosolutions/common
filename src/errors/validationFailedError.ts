import type { ApiErrorItem, ErrorCode } from './customError';
import { CustomError } from './customError';

/** One rejected input. */
export interface ValidationFailure {
  /** The input's name, as the client knows it. */
  field: string;
  message: string;
}

/**
 * Input failed per-field validation.
 *
 * The one error that serialises MORE THAN ONE item — a form gets every field's message in a
 * single 400 instead of one round trip per mistake.
 */
export class ValidationFailedError extends CustomError {
  readonly statusCode = 400;

  readonly failures: ValidationFailure[];

  constructor(failures: ValidationFailure[], code: ErrorCode = 'VALIDATION_FAILED') {
    super('Validation failed', code);

    this.failures = failures;
  }

  serializeErrors(): ApiErrorItem[] {
    // An empty failure list would otherwise serialise to `{ "errors": [] }` — a 400 carrying
    // nothing a client can render, and nothing a log can explain. Fall back to the generic
    // message so the envelope always holds at least one readable item.
    if (this.failures.length === 0) {
      return [{ message: this.message, code: this.code }];
    }

    return this.failures.map(({ field, message }) => ({ message, code: this.code, field }));
  }
}
