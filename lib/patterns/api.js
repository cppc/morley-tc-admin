import {Construct} from "constructs";
import {
  ApiKey,
  ApiKeySourceType,
  AuthorizationType,
  Cors,
  GatewayResponse,
  JsonSchemaType,
  JsonSchemaVersion, LambdaIntegration, LogGroupLogDestination, MethodLoggingLevel,
  Model, ResponseType, RestApi, UsagePlan
} from "aws-cdk-lib/aws-apigateway";
import {LogGroup} from "aws-cdk-lib/aws-logs";
import _ from "lodash";

class Empty extends Model {
  constructor(scope, props) {
    super(scope, `Empty-${props.tag}`, {
      ...props,
      schema: {schema: JsonSchemaVersion.DRAFT4, type: JsonSchemaType.OBJECT}
    })
  }
}

export class ApiRouter extends Construct {
  constructor(scope, id, props) {
    super(scope, id);

    this.api = props.api;
    this.dispatch = props.dispatch;
    // this.requestModel = props.requestModel;
    // this.responseModel = props.responseModel;
    this.fn = props.fn;

    // console.debug("fn:", this.fn);

    const empty = new Empty(this, {restApi: this.api.endpoint, tag: this.authorizer ? 'auth' : 'public'});

    this.resources = _.mapValues(this.dispatch, (v, k) => processPath(this.api.endpoint.root, k));
    _.map(_.keys(this.resources), k => {
      const methods = this.dispatch[k];
      return processResource(this.resources[k], methods, this.fn.function, empty, empty);
    });
  }
}

export class Api extends Construct {
  constructor(scope, id, props) {
    super(scope, id);

    this.authorizer = props.auth;
    this.apiName = props.apiName ?? id;

    const defaultMethodOptions = {
      authorizationType: AuthorizationType.NONE,
    };

    if (this.authorizer) {
      defaultMethodOptions.authorizationType = AuthorizationType.COGNITO;
      defaultMethodOptions.authorizer = this.authorizer;
    } else if (props.useApiKey || props.createApiKey) {
      defaultMethodOptions.apiKeyRequired = true;
    }

    const endpoint = new RestApi(this, 'ApiEndpoint', {
      restApiName: this.apiName,
      defaultMethodOptions,
      defaultCorsPreflightOptions: {
        allowHeaders: ["*"],
        allowOrigins: Cors.ALL_ORIGINS,
        allowMethods: Cors.ALL_METHODS,
        allowCredentials: true,
      },
      ...(props.enableLogging ? {
        deployOptions: {
          accessLogDestination: new LogGroupLogDestination(new LogGroup(this, "RestApiAccess")),
          loggingLevel: MethodLoggingLevel.INFO,
          dataTraceEnabled: true,
        }
      } : {}),
      ...((props.useApiKey || props.createApiKey) ? {
        apiKeySourceType: ApiKeySourceType.HEADER,
      } : {}),
    });

    this.endpoint = endpoint;

    if (props.useApiKey || props.createApiKey) {
      this.usagePlan = new UsagePlan(this, 'ApiUsagePlan', {
        name: `UsagePlan-${id}`,
        apiStages: [
          {
            endpoint,
            stage: endpoint.deploymentStage,
          }
        ]
      });
      if (props.createApiKey) {
        this.apiKey = new ApiKey(this, 'ApiAccessKey');
        this.usagePlan.addApiKey(this.apiKey);
      }
    }

    new GatewayResponse(this, "ApiGatewayResponse", {
      restApi: endpoint,
      type: ResponseType.DEFAULT_4XX,
      responseHeaders: {"Access-Control-Allow-Origin": "'*'"},
    });
  }
}

function processPath(root, path) {
  // console.debug("Path:", path);
  const parts = path.split('/');
  // console.debug("Split:", parts);

  if (parts[0].length === 0) parts.shift();
  let cursor = root;
  // console.debug("Parts:", parts);
  while (parts.length > 0) {
    const p = parts.shift();
    // console.debug("----", p);
    if (cursor.children[p]) {
      cursor = cursor.children[p];
    } else {
      cursor = cursor.addResource(p);
    }
  }
  return cursor;
}

function createMethodOptions(method, reqModel, resModel) {
  return {
    requestModels: {"application/json": reqModel},
    methodResponses: [{
      statusCode: "200",
      responseParameters: {
        "method.response.header.Access-Control-Allow-Origin": true,
      },
      responseModels: {"application/json": resModel},
    }]
  };
}

function processResource(resource, methods, fn, reqModel, resModel, gwa) {
  return _.map(_.keys(methods), m => {
    resource.addMethod(
      m,
      new LambdaIntegration(
        fn,
        {}
      ),
      createMethodOptions(m, reqModel, resModel, gwa)
    )
  })
}

