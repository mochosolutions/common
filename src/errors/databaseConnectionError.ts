import { CustomError } from './customError';

/** The primary datastore could not be reached. */
export class DatabaseConnectionError extends CustomError {
  readonly statusCode = 500;

  constructor() {
    super('Error connecting to database', 'INTERNAL');
  }
}

/** Redis could not be reached. */
export class RedisDatabaseConnectionError extends CustomError {
  readonly statusCode = 500;

  constructor() {
    super('Error connecting to redis database', 'INTERNAL');
  }
}
