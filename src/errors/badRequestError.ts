import type { CustomErrorOptions } from './customError';
import { CustomError } from './customError';

/** The request was malformed, or failed a check that is not per-field. */
export class BadRequestError extends CustomError {
  readonly statusCode = 400;

  constructor(message: string, options: CustomErrorOptions = {}) {
    super(message, 'BAD_REQUEST', options);
  }
}
