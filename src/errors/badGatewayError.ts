import type { CustomErrorOptions } from './customError';
import { CustomError } from './customError';

/** An upstream service the request depends on failed or answered unusably. */
export class BadGatewayError extends CustomError {
  readonly statusCode = 502;

  constructor(message: string, options: CustomErrorOptions = {}) {
    super(message, 'BAD_GATEWAY', options);
  }
}
