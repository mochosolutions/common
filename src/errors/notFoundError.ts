import type { CustomErrorOptions } from './customError';
import { CustomError } from './customError';

/**
 * The addressed thing does not exist, or the caller may not know that it does.
 *
 * Pass the entity and id (`Post abc-123 not found`) whenever they are known — a bare 404 tells a
 * client nothing about which of the ids in its request was the bad one.
 */
export class NotFoundError extends CustomError {
  readonly statusCode = 404;

  constructor(message: string = 'Not Found', options: CustomErrorOptions = {}) {
    super(message, 'NOT_FOUND', options);
  }
}
