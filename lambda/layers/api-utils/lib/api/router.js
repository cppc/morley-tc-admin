import {InvalidMethodException, ValidationException} from "./util/error.js";

export const HttpMethod = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

export class Router {
  constructor(dispatch) {
    this.routes = [];
    Object.keys(dispatch).forEach(k => {
      Object.keys(dispatch[k]).forEach(method => {
        const spec = dispatch[k][method];
        if (typeof spec === 'function') {
          this.add(method, k, spec)
        } else {
          this.add(method, k, spec.handler, {
            auth: spec.auth,
            interaction: spec.interaction,
          })
        }
      })
    })
    console.debug("Routes:", this.routes);
  }

  add(method, pathStr, handler, data) {
    console.debug("Add path:", method, pathStr);
    const path = pathStr
      .split('/')
      .filter(e => !!e)
      .map(value => ((value.startsWith('{') && value.endsWith('}'))
        ? { value: value.substring(1, value.length - 1), param: true }
        : { value } ));
    console.debug("Add path:", path);
    this.routes.push({
      method,
      path,
      handler,
      data
    })
  }

  find(event) {
    let bestRoute = undefined;
    let bestScore = -1;

    const { httpMethod, path, body } = event;

    console.debug("Find", httpMethod, path);

    for (const route of this.routes) {
      const score = tryMatch(route, httpMethod, path.split('/')
        .filter(Boolean));
      if (score > bestScore) {
        bestRoute = route;
        bestScore = score;
      }
    }
    if (!bestRoute) {
      return undefined;
    }
    return {
      handler: bestRoute.handler,
      params: getParams(event),
      query: getQuery(event),
      path: path,
      data: bestRoute.data,
      body: handleHTTPBody(httpMethod, body),
      method: httpMethod,
      headers: event.headers,
    }
  }
}

function tryMatch(route, method, path) {
  if (method !== route.method || path.length !== route.path.length) {
    return -1;
  }
  let score = 0;
  for (let i = 0; i < path.length; i++) {
    if (!route.path[i].param) {
      if (path[i] !== route.path[i].value) {
        return -1;
      }
      score++;
    }
  }
  return score;
}

const getParams = event => ({...event['pathParameters']});
const getQuery = event => ({...event['queryStringParameters']});

const handleBody = (body) => {
  console.debug("Dispatch - handle body:", body);
  let request = {};
  if (body) {
    try {
      request = JSON.parse(body)
    } catch (e) {
      throw new ValidationException(`Invalid JSON request ${e.message}`);
    }
  }
  console.debug("Dispatch - parsed result:", request);
  return request;
}

const handleHTTPBody = (method, body) => {
  console.debug("Dispatch - process body:", body, "for method:", method);
  if (body) {
    if ((method === 'PUT' || method === 'POST')) {
      return handleBody(body)
    } else {
      throw new InvalidMethodException(`Invalid HTTP method`);
    }
  }
  return null;
}
