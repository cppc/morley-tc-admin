import {Exception} from "../exceptions/exception.js";

export class DatastoreException extends Exception {
  constructor(...params) {
    super(...params);
    this.code = 'DATASTORE'
  }
}

export class InvalidOperationException extends DatastoreException {
  constructor(...params) {
    super(...params);
    this.code = "VALIDATION";
  }
}

export class NoSuchEntityException extends DatastoreException {
  constructor(...params) {
    super(...params);
    this.code = "NOT_FOUND";
  }
}

export class ConflictException extends DatastoreException {
  constructor(...params) {
    super(...params);
    this.code = "CONFLICT";
  }
}
