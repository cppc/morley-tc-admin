import {RemovalPolicy, Duration} from "aws-cdk-lib";
import {
  AccountRecovery, 
  CfnUserPoolUser, 
  Mfa, 
  UserPool, 
  UserPoolClient
} from "aws-cdk-lib/aws-cognito";
import {Construct} from "constructs";
import {CognitoUserPoolsAuthorizer} from "aws-cdk-lib/aws-apigateway";

/**
 * TC Admin Authentication construct providing Cognito User Pool
 * with simple email/password authentication for TC admin interface
 */
export class TcAuth extends Construct {
  constructor(scope, id, props = {}) {
    super(scope, id);

    const { 
      prefix, 
      adminEmail, 
      passwordPolicy = {},
      tokenValidity = {},
      mfa = 'OFF',
      accountRecovery = 'NONE',
      selfSignUpEnabled = false,
      removalPolicy = RemovalPolicy.DESTROY
    } = props;

    // Create User Pool with simple email/password authentication
    this.userPool = new UserPool(this, "TcUserPool", {
      userPoolName: `${prefix}-tc-admin-users`,
      // Email as username
      signInAliases: {
        email: true,
        username: false
      },
      // Auto-verify email addresses
      autoVerify: {
        email: true
      },
      // Password policy (configurable)
      passwordPolicy: {
        minLength: passwordPolicy.minLength || 8,
        requireDigits: passwordPolicy.requireDigits ?? true,
        requireLowercase: passwordPolicy.requireLowercase ?? true,
        requireSymbols: passwordPolicy.requireSymbols ?? false,
        requireUppercase: passwordPolicy.requireUppercase ?? true
      },
      // MFA setting (configurable)
      mfa: mfa === 'OFF' ? Mfa.OFF : (mfa === 'OPTIONAL' ? Mfa.OPTIONAL : Mfa.REQUIRED),
      // Account recovery (configurable)
      accountRecovery: accountRecovery === 'NONE' ? AccountRecovery.NONE : 
                      (accountRecovery === 'EMAIL' ? AccountRecovery.EMAIL_ONLY : 
                       accountRecovery === 'PHONE' ? AccountRecovery.PHONE_ONLY_WITHOUT_MFA : AccountRecovery.EMAIL_AND_PHONE_WITHOUT_MFA),
      // Self signup (configurable)
      selfSignUpEnabled,
      // Removal policy (configurable)
      removalPolicy,
      // Standard attributes
      standardAttributes: {
        email: {
          required: true,
          mutable: true
        },
        fullname: {
          required: false,
          mutable: true
        }
      }
    });

    // Create App Client for authentication
    this.appClient = this.userPool.addClient("TcAdminClient", {
      userPoolClientName: `${prefix}-tc-admin-client`,
      // Enable USER_PASSWORD_AUTH flow for simple username/password login
      authFlows: {
        userPassword: true,
        userSrp: true, // Also enable SRP for better security if needed
        adminUserPassword: true // Allow admin to set passwords
      },
      // Token validity (configurable)
      accessTokenValidity: tokenValidity.accessToken || Duration.hours(1),
      refreshTokenValidity: tokenValidity.refreshToken || Duration.days(30),
      idTokenValidity: tokenValidity.idToken || Duration.hours(1),
      // Prevent user existence errors
      preventUserExistenceErrors: true
    });

    // Create default admin user if email is provided
    if (adminEmail) {
      this.adminUser = new CfnUserPoolUser(this, "TcAdminUser", {
        userPoolId: this.userPool.userPoolId,
        username: adminEmail,
        userAttributes: [
          {
            name: "email",
            value: adminEmail,
          },
          {
            name: "email_verified", 
            value: "true"
          }
        ],
        // User will need to set password on first login
        temporaryPassword: this.generateTemporaryPassword(),
        messageAction: "SUPPRESS" // Don't send welcome email automatically
      });
    }

    // Create API Gateway authorizer
    this.authorizer = new CognitoUserPoolsAuthorizer(this, "TcApiAuthorizer", {
      cognitoUserPools: [this.userPool],
      authorizerName: `${prefix}-tc-admin-authorizer`
    });
  }

  /**
   * Generate a temporary password that meets the password policy
   */
  generateTemporaryPassword() {
    // Generate a secure temporary password
    // In production, this would be generated securely and provided to the admin
    return "TempPass123!";
  }

  /**
   * Get the User Pool ID for use in Lambda functions
   */
  getUserPoolId() {
    return this.userPool.userPoolId;
  }

  /**
   * Get the App Client ID for frontend configuration
   */
  getClientId() {
    return this.appClient.userPoolClientId;
  }

  /**
   * Get outputs for CloudFormation stack
   */
  outputs() {
    return [
      ["TcUserPoolId", this.userPool.userPoolId],
      ["TcUserPoolClientId", this.appClient.userPoolClientId],
      ["TcUserPoolArn", this.userPool.userPoolArn]
    ];
  }
}