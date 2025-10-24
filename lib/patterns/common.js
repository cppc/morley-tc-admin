import { ok } from 'assert';

export const PROJECT_NAME = process.env["PROJECT_NAME"]
export const PROJECT_ENV = process.env["PROJECT_ENV"]
export const PROJECT_EMAIL = process.env["PROJECT_EMAIL"]

// ok(PROJECT_NAME, "Missing PROJECT_NAME")
// ok(PROJECT_ENV, "Missing PROJECT_ENV")
// ok(PROJECT_EMAIL, "Missing PROJECT_EMAIL")

export const PROJECT_STACK_NAME = `${PROJECT_NAME}-${PROJECT_ENV}`

export const COGNITO_USER_POOL_ID_NAME = `${PROJECT_STACK_NAME}-CognitoUserPoolId`;
export const COGNITO_APP_CLIENT_ID_NAME = `${PROJECT_STACK_NAME}-CognitoAppClientID`;
export const API_GATEWAY_URL_NAME = `${PROJECT_STACK_NAME}-ApiGatewayUrl`;
export const API_GATEWAY_AUTH_URL_NAME = `${PROJECT_STACK_NAME}-ApiGatewayAuthUrl`;
