import type { CustomErrorOptions } from './customError';
import { CustomError } from './customError';

/**
 * The server failed for a reason the caller cannot act on.
 *
 * The default message is deliberately generic: this body reaches clients, so a thrown message
 * must never carry internals. Log the detail, send this.
 */
export class InternalServerError extends CustomError {
  readonly statusCode = 500;

  constructor(message: string = 'Something went wrong', options: CustomErrorOptions = {}) {
    super(message, 'INTERNAL', options);
  }
}
