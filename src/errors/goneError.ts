import type { CustomErrorOptions } from './customError';
import { CustomError } from './customError';

/**
 * The thing existed and is permanently gone — an expired invite, a deleted record. Prefer this
 * over a 404 when the client benefits from knowing the difference.
 */
export class GoneError extends CustomError {
  readonly statusCode = 410;

  constructor(message: string, options: CustomErrorOptions = {}) {
    super(message, 'GONE', options);
  }
}
