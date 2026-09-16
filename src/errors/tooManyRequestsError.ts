import type { CustomErrorOptions } from './customError';
import { CustomError } from './customError';

/** The caller exceeded a rate or plan limit and should back off. */
export class TooManyRequestsError extends CustomError {
  readonly statusCode = 429;

  constructor(message: string, options: CustomErrorOptions = {}) {
    super(message, 'RATE_LIMITED', options);
  }
}
