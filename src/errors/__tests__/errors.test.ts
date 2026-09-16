import { BadGatewayError } from '../badGatewayError';
import { BadRequestError } from '../badRequestError';
import { ConflictError } from '../conflictError';
import type { ApiErrorItem } from '../customError';
import { CustomError } from '../customError';
import { DatabaseConnectionError, RedisDatabaseConnectionError } from '../databaseConnectionError';
import { ForbiddenError } from '../forbiddenError';
import { GoneError } from '../goneError';
import { InternalServerError } from '../internalServerError';
import { NotFoundError } from '../notFoundError';
import { TooManyRequestsError } from '../tooManyRequestsError';
import { UnauthorizedError } from '../unauthorizedError';
import { ValidationFailedError } from '../validationFailedError';

// ==============================|| ERROR CONTRACT ||============================== //

/**
 * These classes cross a package boundary: consuming APIs throw them and their `errorHandler`
 * turns `serializeErrors()` straight into an HTTP response body. A change here is a change to
 * every consumer's API contract, so the shapes are pinned.
 */

/** A direct subclass, standing in for the ones apps declare locally. */
class SeatLimitReachedError extends CustomError {
  readonly statusCode = 429;

  constructor() {
    super('Seat limit reached', 'RATE_LIMITED');
  }
}

/** A subclass of a subclass — the case the base's `new.target` prototype fix has to survive. */
class PostNotFoundError extends NotFoundError {
  constructor(id: string) {
    super(`Post ${id} not found`);
  }
}

/** A subclass that replaces the body entirely, as `ValidationFailedError` does. */
class LegacyShapedError extends CustomError {
  readonly statusCode = 500;

  constructor() {
    super('Legacy', 'INTERNAL');
  }

  serializeErrors(): ApiErrorItem[] {
    return [
      { message: 'first', code: this.code },
      { message: 'second', code: this.code },
    ];
  }
}

describe('CustomError', () => {
  it('is the common base every error extends', () => {
    // The consuming errorHandler catches on this base, and apps subclass it locally too,
    // so both hierarchies must be caught by the same `instanceof` check.
    expect(new BadRequestError('x')).toBeInstanceOf(CustomError);
    expect(new NotFoundError()).toBeInstanceOf(CustomError);
    expect(new UnauthorizedError()).toBeInstanceOf(CustomError);
    expect(new DatabaseConnectionError()).toBeInstanceOf(CustomError);
  });

  it('survives instanceof for a direct subclass when compiled to ES5', () => {
    // Object.setPrototypeOf(this, new.target.prototype) in the BASE is what makes this work.
    const error = new SeatLimitReachedError();

    expect(error).toBeInstanceOf(SeatLimitReachedError);
    expect(error).toBeInstanceOf(CustomError);
    expect(error).toBeInstanceOf(Error);
  });

  it('survives instanceof for a subclass of a subclass', () => {
    // `new.target` resolves to the most derived constructor, so the middle class does not need
    // its own prototype line — this assertion is the proof.
    const error = new PostNotFoundError('abc-123');

    expect(error).toBeInstanceOf(PostNotFoundError);
    expect(error).toBeInstanceOf(NotFoundError);
    expect(error).toBeInstanceOf(CustomError);
    expect(error.statusCode).toBe(404);
    expect(error.serializeErrors()).toEqual([
      { message: 'Post abc-123 not found', code: 'NOT_FOUND' },
    ]);
  });

  it('serialises message and code, omitting field, when no field is given', () => {
    expect(new BadRequestError('Title is required').serializeErrors()).toEqual([
      { message: 'Title is required', code: 'BAD_REQUEST' },
    ]);
    expect(new BadRequestError('Title is required').serializeErrors()[0]).not.toHaveProperty(
      'field'
    );
  });

  it('serialises the field when one is given', () => {
    const error = new BadRequestError('Title is required', { field: 'title' });

    expect(error.field).toBe('title');
    expect(error.serializeErrors()).toEqual([
      { message: 'Title is required', code: 'BAD_REQUEST', field: 'title' },
    ]);
  });

  it('uses the supplied code when a throw site overrides the class default', () => {
    const error = new ForbiddenError('Organization is suspended', { code: 'UNAUTHORIZED' });

    expect(error.code).toBe('UNAUTHORIZED');
    expect(error.statusCode).toBe(403);
    expect(error.serializeErrors()).toEqual([
      { message: 'Organization is suspended', code: 'UNAUTHORIZED' },
    ]);
  });

  it('keeps a subclass override of serializeErrors', () => {
    expect(new LegacyShapedError().serializeErrors()).toEqual([
      { message: 'first', code: 'INTERNAL' },
      { message: 'second', code: 'INTERNAL' },
    ]);
  });

  it('exposes the message as Error.message', () => {
    expect(new ConflictError('Slug already taken').message).toBe('Slug already taken');
  });
});

describe('BadRequestError', () => {
  it('serialises the supplied message with a 400 and BAD_REQUEST', () => {
    const error = new BadRequestError('Cannot publish without an author');

    expect(error.statusCode).toBe(400);
    expect(error.code).toBe('BAD_REQUEST');
    expect(error.serializeErrors()).toEqual([
      { message: 'Cannot publish without an author', code: 'BAD_REQUEST' },
    ]);
  });
});

describe('ValidationFailedError', () => {
  it('serialises one item per failure when several fields are invalid', () => {
    const error = new ValidationFailedError([
      { field: 'email', message: 'Enter a valid email address' },
      { field: 'password', message: 'Use at least 12 characters' },
    ]);

    expect(error.statusCode).toBe(400);
    expect(error.code).toBe('VALIDATION_FAILED');
    expect(error.serializeErrors()).toEqual([
      { message: 'Enter a valid email address', code: 'VALIDATION_FAILED', field: 'email' },
      { message: 'Use at least 12 characters', code: 'VALIDATION_FAILED', field: 'password' },
    ]);
  });

  it('serialises one generic item when the failure list is empty', () => {
    // Never an empty `errors` array: a 400 whose body holds no item is unrenderable by a client
    // and unexplainable in a log. The generic message stands in.
    expect(new ValidationFailedError([]).serializeErrors()).toEqual([
      { message: 'Validation failed', code: 'VALIDATION_FAILED' },
    ]);
  });

  it('uses the supplied code on every item when one is given', () => {
    const error = new ValidationFailedError(
      [{ field: 'name', message: 'Already taken' }],
      'CONFLICT'
    );

    expect(error.serializeErrors()).toEqual([
      { message: 'Already taken', code: 'CONFLICT', field: 'name' },
    ]);
  });

  it('carries a generic Error.message describing the whole failure', () => {
    expect(new ValidationFailedError([]).message).toBe('Validation failed');
  });
});

describe('UnauthorizedError', () => {
  it('defaults to a 401 asking the caller to authenticate', () => {
    const error = new UnauthorizedError();

    expect(error.statusCode).toBe(401);
    expect(error.serializeErrors()).toEqual([
      { message: 'Authentication required', code: 'UNAUTHORIZED' },
    ]);
  });
});

describe('ForbiddenError', () => {
  it('defaults to a 403 when no message is given', () => {
    const error = new ForbiddenError();

    expect(error.statusCode).toBe(403);
    expect(error.serializeErrors()).toEqual([{ message: 'Not allowed', code: 'FORBIDDEN' }]);
  });
});

describe('NotFoundError', () => {
  it('serialises a generic body when constructed without a message', () => {
    const error = new NotFoundError();

    expect(error.statusCode).toBe(404);
    expect(error.serializeErrors()).toEqual([{ message: 'Not Found', code: 'NOT_FOUND' }]);
  });

  it('uses the same string for Error.message as for the body when given no message', () => {
    // 2.x set Error.message to 'Route not found' while serialising 'Not Found' — two strings for
    // one error, so a log line and the response body disagreed. 3.0.0 keeps one.
    expect(new NotFoundError().message).toBe('Not Found');
  });

  it('serialises the supplied message when given one', () => {
    const error = new NotFoundError('Post abc-123 not found');

    expect(error.serializeErrors()).toEqual([
      { message: 'Post abc-123 not found', code: 'NOT_FOUND' },
    ]);
    expect(error.message).toBe('Post abc-123 not found');
  });
});

describe('ConflictError', () => {
  it('serialises a 409 with CONFLICT', () => {
    const error = new ConflictError('That NAICS code is already targeted', { field: 'code' });

    expect(error.statusCode).toBe(409);
    expect(error.serializeErrors()).toEqual([
      { message: 'That NAICS code is already targeted', code: 'CONFLICT', field: 'code' },
    ]);
  });
});

describe('GoneError', () => {
  it('serialises a 410 with GONE', () => {
    const error = new GoneError('That invitation has expired');

    expect(error.statusCode).toBe(410);
    expect(error.serializeErrors()).toEqual([
      { message: 'That invitation has expired', code: 'GONE' },
    ]);
  });
});

describe('TooManyRequestsError', () => {
  it('serialises a 429 with RATE_LIMITED', () => {
    const error = new TooManyRequestsError('Too many sign-in attempts');

    expect(error.statusCode).toBe(429);
    expect(error.serializeErrors()).toEqual([
      { message: 'Too many sign-in attempts', code: 'RATE_LIMITED' },
    ]);
  });
});

describe('BadGatewayError', () => {
  it('serialises a 502 with BAD_GATEWAY', () => {
    const error = new BadGatewayError('SAM.gov did not respond');

    expect(error.statusCode).toBe(502);
    expect(error.serializeErrors()).toEqual([
      { message: 'SAM.gov did not respond', code: 'BAD_GATEWAY' },
    ]);
  });
});

describe('InternalServerError', () => {
  it('defaults to a generic 500 body that leaks nothing', () => {
    const error = new InternalServerError();

    expect(error.statusCode).toBe(500);
    expect(error.serializeErrors()).toEqual([
      { message: 'Something went wrong', code: 'INTERNAL' },
    ]);
  });
});

describe('DatabaseConnectionError', () => {
  it('serialises a 500 naming the datastore', () => {
    const error = new DatabaseConnectionError();

    expect(error.statusCode).toBe(500);
    expect(error.serializeErrors()).toEqual([
      { message: 'Error connecting to database', code: 'INTERNAL' },
    ]);
  });
});

describe('RedisDatabaseConnectionError', () => {
  it('serialises a 500 naming redis', () => {
    const error = new RedisDatabaseConnectionError();

    expect(error.statusCode).toBe(500);
    expect(error.serializeErrors()).toEqual([
      { message: 'Error connecting to redis database', code: 'INTERNAL' },
    ]);
  });
});
