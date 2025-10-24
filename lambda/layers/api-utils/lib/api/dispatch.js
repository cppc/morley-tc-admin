import moment from "moment";

import {GetParametersByPathCommand, SSMClient} from "@aws-sdk/client-ssm";
import {ApiException} from "./util/error.js";
import {InvalidOperationException, NoSuchEntityException} from "/opt/lib/datastore/dbexception.js";
import {formatResponse, getUserInfo, isAuthenticated} from "./index.mjs";
import {AdminDatastore} from '/opt/lib/datastore/admindb.js';
import {Datastore} from '/opt/lib/datastore/db.js';
import {Router} from "./router.js";

const handleError = error => {
  if (error instanceof NoSuchEntityException) {
    error = new NotFoundException(error.message)
  } else if (error instanceof InvalidOperationException)  {
    error = new ValidationException(error.message)
  }
  if (error instanceof ApiException) {
    console.error(`${error.code}: ${error.message} ${error.stack}`);
    return formatResponse(error.code, error.message);
  } else {
    console.error(`${error.message} ${error.stack}`);
    return formatResponse(500, `Unhandled exception: ${error.message} ${error.stack}`);
  }
}

const auditLog = new Datastore("AuditLog");
const ssm_client = new SSMClient({});

const handleResponse = async (request, response) => {
  const {user, method, path, query, params, data, appId} = request;
  const apiResponse = formatResponse(
    response.statusCode || 200,
    response.response,
    response.options
  );
  let auditRecord = {
    userId: user ? user.id : '',
    method,
    path,
    query: JSON.stringify(query),
    params: JSON.stringify(params),
    request: JSON.stringify(request.request),
    response: apiResponse.body,
    statusCode: apiResponse.statusCode,
    interactionType: (data && data.interaction) ? data.interaction.type : 'unknown',
    subject: (data && data.interaction) ? data.interaction.subject : 'unknown',
    timestamp: moment().format(),
    appId,
  };
  if (data && data.interaction) {
    auditRecord = await auditLog.create(auditRecord);
  }
  console.log("<auditlog>", auditRecord);
  return apiResponse;
}

const loadParameters = async (prefix, appId) => {
  const paramsInput = {
    Path: `/${prefix}-${appId}`,
  }
  try {
    const paramsResult = await ssm_client.send(new GetParametersByPathCommand(paramsInput));
    if (paramsResult && paramsResult.Parameters) {
      return paramsResult.Parameters;
    }
  } catch (e) {
    console.error("Parameter load failed for", prefix, appId);
  }
  return {}
}

export const dispatcher = (dispatch, context) => {

  // console.debug("Create dispatcher:", Object.keys(dispatch));

  const admindb = new AdminDatastore();
  const router = new Router(dispatch);

  const getUser = async (event) => {
    if (event) {
      const authenticatedUser = await getUserInfo(event);
      if (authenticatedUser && authenticatedUser.email) {
        return await admindb.getUserByEmail(authenticatedUser.email);
      }
    }
    return null;
  }

  // A function that dispatches an API call
  return async (event) => {

    console.debug("Handle event:", event);

    let response;
    let route;

    try {
      route = router.find(event);
    } catch (e) {
      return handleError(e)
    }

    if (route) {
      console.debug("Route:", route);
      const handler = route.handler;
      const user = await getUser(event);
      const {query, params, path, data, body, method, headers} = route;
      const appId = headers['x-primo-appid'] ?? 'unregistered';
      const app = await loadParameters(process.env.PARAMETER_PREFIX, appId);

      try {
        const requestContext = {
          user,
          app: {
            ...app,
            appId,
          },
          event,
          request: body,
          ...context,
          params,
          query,
          path,
          data,
          method,
        }

        console.debug("Authenticate:", requestContext, data.auth);

        if (data.auth) {
          isAuthenticated(user, data.auth, requestContext);
        }

        console.debug("Dispatch:", requestContext);

        const apiResult = await handler(requestContext);

        response = await handleResponse(
          requestContext,
          apiResult
        );

      } catch (e) {
        response = handleError(e);
      }
    } else {
      return formatResponse(404, {
        message: `Path: ${event.path} not found`
      });
    }
    return response;
  };
}

export const eventDispatcher = (db, handler) => {
  db = db ?? new AdminDatastore();

  // A function that dispatches an API call
  const result = async (event) => {
    console.log(event);

    // Get the user
    const user = await getUserInfo(event);

    const requestContext = {
      db,
      event,
    }

    let response;

    if (event && event.Records) {
      const results = await Promise.all(event.Records.map(r => {
        try {
          const record = handleBody(r.body);
          const responseContext = {
            ...requestContext,
            record
          };
          return handler(responseContext);
        } catch (e) {
          return null;
        }
      }));
      response = results.filter(r => r == null)
    }

    return response
  }
}
