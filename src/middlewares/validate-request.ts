import { Request, Response, NextFunction } from 'express';
import { validationResult } from 'express-validator';
import { BadRequestError  } from '../errors/bad-request-error';
import Validators from '../validators';

interface Validator {
  validate: (data: any, options?: any) => Promise<any>;
}

interface ValidatorMap {
  [key: string]: Validator;
}


export const validateRequest = (validatorName: string, validators: ValidatorMap) => {
  if(!validators.hasOwnProperty(validatorName)){
    throw new Error(`'${validatorName}' validator does not exist`)
  }
  return async function(req: Request, res: Response, next: NextFunction) {
    try {
        const validated = await validators[validatorName].validate({
          body: req.body,
          // query: req.query,
          params: req.params,
        },
        {
          stripUnknown: true
        });
        req.body = validated.body
        next()
    } catch (err: any) {
        console.error("Validation Error", err)
        //* Pass err to next
        //! If validation error occurs call next with HTTP 422. Otherwise HTTP 500

        throw new BadRequestError("Validation not working...")
    }
}
 
}