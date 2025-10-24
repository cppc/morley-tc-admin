import {CfnOutput} from "aws-cdk-lib";
import {ApiAuth} from "./auth.js";
import {COGNITO_APP_CLIENT_ID_NAME, COGNITO_USER_POOL_ID_NAME, PROJECT_STACK_NAME} from "./common.js";
import {ApiLambdaStrategy, ApiLayer, ApiSingleDirStrategy} from "./lambda.js";
import {Construct} from "constructs";
import {AdminTables} from "../adminTables.js";

export class ApiInfrastructure extends Construct {
  constructor(scope, id, props) {
    super(scope, id);

    this.tables = new AdminTables(this, "AdminTables");

    this.auth = new ApiAuth(this, "ApiAuth", {
      email: props.email,
    });

    const strategy = new ApiSingleDirStrategy({
      dir: "admin",
      codeBase: props.codeBase,
      stackName: PROJECT_STACK_NAME,
      cognitoPoolId: this.auth.userPool.userPoolId,
      cognitoClientId: this.auth.appClient.userPoolClientId,
      managedPolicies: props.managedPolicies,
    });

    this.strategy = strategy;

    new ApiLayer(this, "api", {
      strategy
    });

    new ApiLayer(this, "datastore", {
      strategy,
    });
  }

  outputs() {
    return [
      [COGNITO_USER_POOL_ID_NAME, this.auth.userPool.userPoolId],
      [COGNITO_APP_CLIENT_ID_NAME, this.auth.appClient.userPoolClientId],
    ]
  }
}
