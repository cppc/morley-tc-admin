import {RemovalPolicy} from "aws-cdk-lib";
import {AccountRecovery, CfnUserPoolUser, Mfa, OAuthScope, UserPool} from "aws-cdk-lib/aws-cognito";
import {Construct} from "constructs";
import {CognitoUserPoolsAuthorizer} from "aws-cdk-lib/aws-apigateway";

export class ApiRoles extends Construct {
  constructor(scope, id, props) {
    super(scope, id);
  }
}

export class ApiAuth extends Construct {
  constructor(scope, id, props) {
    super(scope, id);

    this.roles = new ApiRoles(this, "ApiExecutionRoles", {});
    this.userPool = new UserPool(this, "UserPool", {
      passwordPolicy: {
        minLength: 8,
        requireDigits: true,
        requireLowercase: true,
        requireSymbols: true,
        requireUppercase: true
      },
      mfa: Mfa.OFF,
      accountRecovery: AccountRecovery.NONE,
      selfSignUpEnabled: false,
      removalPolicy: RemovalPolicy.DESTROY
    });

    // this.userPoolDomain = this.userPool.addDomain("ApiLoginDomain", {
    //   cognitoDomain: {
    //     domainPrefix: `${PROJECT_STACK_NAME}-`,
    //   },
    // });
    //
    // const cloudfrontUrl = `https://${props.cloudfronDistributionUrl}`;
    this.appClient = this.userPool.addClient("ApiClient", {
      authFlows: { userPassword: true },
      // oAuth: {
      //   callbackUrls: [cloudfrontUrl],
      //   logoutUrls: [cloudfrontUrl],
      //   flows: { implicitCodeGrant: true, userPassword: true },
      //   scopes: [OAuthScope.PROFILE, OAuthScope.OPENID],
      // },
    });

    this.user = new CfnUserPoolUser(this, "UserPool-DefaultUser", {
      userPoolId: this.userPool.userPoolId,
      userAttributes: [
        {
          name: "email",
          value: props.email,
        },
      ],
      username: props.email
    });

    this.gatewayAuthorizer = new CognitoUserPoolsAuthorizer(this, "RestApiAuthorizer", {
      cognitoUserPools: [this.userPool]
    });
  }
}
