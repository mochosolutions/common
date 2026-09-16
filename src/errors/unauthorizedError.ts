import type { CustomErrorOptions } from './customError';
import { CustomError } from './customError';

/** No usable credentials. The caller should authenticate and retry. */
export class UnauthorizedError extends CustomError {
  readonly statusCode = 401;

  constructor(message: string = 'Authentication required', options: CustomErrorOptions = {}) {
    super(message, 'UNAUTHORIZED', options);
  }
}
