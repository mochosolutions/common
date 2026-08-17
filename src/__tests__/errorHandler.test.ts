import { Request, Response, NextFunction } from 'express';
import { BadRequestError } from '../errors/bad-request-error';
import { errorHandler } from '../middlewares/error-handler';

/**
 * `errorHandler` used to answer 500-class faults with HTTP 400, reporting a server
 * fault to the client as a bad request. These guard the status on both branches.
 */
interface ResMock {
  status: jest.Mock;
  send: jest.Mock;
}

const makeRes = (): ResMock => {
  const res: ResMock = { status: jest.fn(), send: jest.fn() };
  res.status.mockReturnValue(res);
  res.send.mockReturnValue(res);
  return res;
};

const invoke = (err: Error) => {
  const res = makeRes();
  errorHandler(
    err,
    {} as Request,
    res as unknown as Response,
    (() => undefined) as NextFunction
  );
  return res;
};

describe('errorHandler', () => {
  let consoleError: jest.SpyInstance;

  beforeEach(() => {
    consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  it('responds 500 when the error is not a CustomError', () => {
    const res = invoke(new Error('boom'));

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.send).toHaveBeenCalledWith({
      errors: [{ message: 'Something went wrong' }],
    });
  });

  it("responds with the error's own status when it is a CustomError", () => {
    const res = invoke(new BadRequestError('title is required'));

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.send).toHaveBeenCalledWith({
      errors: [{ message: 'title is required' }],
    });
  });
});
