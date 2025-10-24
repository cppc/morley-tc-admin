
export class Exception extends Error {
  constructor(...params) {

    super(...params)

    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, Exception)
    }

    this.code = 'GENERIC'
  }
}

export default Exception;
