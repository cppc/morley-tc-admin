
import {mapErrorCode} from "./events.js";

export const formatResponse = (errorCode, body, opts = {}) => {
  const defaultOpts = { json: true, cors: true, headers: {} };
  const { json, cors, headers } = { ...defaultOpts, ...opts };
  console.debug("Formatting response:", errorCode, body, json, cors, headers);
  if (json) {
    body = JSON.stringify(body);
    console.debug("Stringified response:", body);
  }
  const statusCode = mapErrorCode(errorCode);
  console.debug("Status code:", statusCode);
  const response = {
    statusCode,
    body,
    headers
  }
  if (cors) {
    response.headers['Access-Control-Allow-Origin'] = '*';
    // response.headers['Allow'] = 'OPTIONS,POST,GET,PUT,DELETE';
    response.headers['Access-Control-Allow-Methods'] = 'DELETE,GET,HEAD,OPTIONS,PATCH,POST,PUT';
    response.headers['Access-Control-Allow-Headers'] = '*';
    // response.headers["Access-Control-Allow-Headers"] = "Content-Type,X-Primo-AppId,X-Amz-Date,X-Amz-Security-Token,Authorization,X-Api-Key,X-Requested-With,Accept,Access-Control-Allow-Methods,Access-Control-Allow-Origin,Access-Control-Allow-Headers";
    response.headers["X-Requested-With"] = "*";
  }
  console.debug('Response to API:', response);
  return response;
}
