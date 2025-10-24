
export class ApiException extends Error {
  constructor(code = 'GENERIC', ...params) {

    super(...params)

    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, ApiException)
    }

    this.code = code
  }
}

export class NotFoundException extends ApiException {
  constructor(...params) {
    super('NOT_FOUND', ...params);
  }
}

export class ValidationException extends ApiException {
  constructor(...params) {
    super('VALIDATION', ...params);
  }
}

export class InvalidMethodException extends ApiException {
  constructor(...params) {
    super('INVALID_METHOD', ...params);
  }
}

export class UnauthorizedException extends ApiException {
  constructor(...params) {
    super('UNAUTHORIZED', ...params);
  }
}

