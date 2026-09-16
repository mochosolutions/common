import type { CustomErrorOptions } from './customError';
import { CustomError } from './customError';

/** Credentials are valid, but they do not permit this. Re-authenticating will not help. */
export class ForbiddenError extends CustomError {
  readonly statusCode = 403;

  constructor(message: string = 'Not allowed', options: CustomErrorOptions = {}) {
    super(message, 'FORBIDDEN', options);
  }
}
