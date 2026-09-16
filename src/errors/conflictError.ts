import type { CustomErrorOptions } from './customError';
import { CustomError } from './customError';

/**
 * The request conflicts with existing state — a duplicate, or a transition the current state does
 * not allow. Distinct from a 400, which says the request itself was malformed.
 */
export class ConflictError extends CustomError {
  readonly statusCode = 409;

  constructor(message: string, options: CustomErrorOptions = {}) {
    super(message, 'CONFLICT', options);
  }
}
