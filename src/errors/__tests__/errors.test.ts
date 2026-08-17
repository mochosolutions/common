import { BadRequestError } from '../bad-request-error';
import { CustomError } from '../custom-error';
import { DatabaseConnectionError } from '../database-connection-error';
import { NotAuthorizedError } from '../not-authorized-error';
import { NotFoundError } from '../not-found-error';

// ==============================|| ERROR CONTRACT ||============================== //

/**
 * These classes cross a package boundary: consuming APIs throw them and the shared
 * `errorHandler` turns `serializeErrors()` straight into an HTTP response body. A change
 * here is a change to every consumer's API contract, so the shapes are pinned.
 */

describe('CustomError', () => {
  it('is the common base every error extends', () => {
    // The consuming errorHandler catches on this base, and apps subclass it locally too,
    // so both hierarchies must be caught by the same `instanceof` check.
    expect(new BadRequestError('x')).toBeInstanceOf(CustomError);
    expect(new NotFoundError()).toBeInstanceOf(CustomError);
    expect(new NotAuthorizedError()).toBeInstanceOf(CustomError);
    expect(new DatabaseConnectionError()).toBeInstanceOf(CustomError);
  });

  it('survives instanceof across the prototype reset', () => {
    // Object.setPrototypeOf in each constructor is what makes this work when the code is
    // compiled to ES5 — without it these assertions fail.
    const error = new NotFoundError();

    expect(error).toBeInstanceOf(NotFoundError);
    expect(error).toBeInstanceOf(Error);
  });
});

describe('NotFoundError', () => {
  it('serialises to a generic body when constructed without a message', () => {
    expect(new NotFoundError().statusCode).toBe(404);
    expect(new NotFoundError().serializeErrors()).toEqual([{ message: 'Not Found' }]);
  });

  it('keeps the generic Error message when constructed without a message', () => {
    expect(new NotFoundError().message).toBe('Route not found');
  });

  it('carries a NOT_FOUND code without serialising it', () => {
    // The consuming APIs' local error classes all declare a `code`; the merged class keeps it
    // so replacing them is not a silent narrowing. It is deliberately not in the response body.
    expect(new NotFoundError().code).toBe('NOT_FOUND');
    expect(new NotFoundError('x').serializeErrors()[0]).not.toHaveProperty('code');
  });

  it('serialises the supplied message when given one', () => {
    const error = new NotFoundError('Post abc-123 not found');

    expect(error.statusCode).toBe(404);
    expect(error.serializeErrors()).toEqual([{ message: 'Post abc-123 not found' }]);
    expect(error.message).toBe('Post abc-123 not found');
  });
});

describe('BadRequestError', () => {
  it('serialises the supplied message with a 400', () => {
    const error = new BadRequestError('Cannot publish without an author');

    expect(error.statusCode).toBe(400);
    expect(error.serializeErrors()).toEqual([{ message: 'Cannot publish without an author' }]);
  });
});

describe('NotAuthorizedError', () => {
  it('serialises to a 401', () => {
    expect(new NotAuthorizedError().statusCode).toBe(401);
  });
});

describe('DatabaseConnectionError', () => {
  it('serialises to a 500', () => {
    expect(new DatabaseConnectionError().statusCode).toBe(500);
  });
});
