import { DynamoDBClient, PutItemCommand } from "@aws-sdk/client-dynamodb";
import { marshall } from "@aws-sdk/util-dynamodb";

// Initialize DynamoDB client
const dynamoClient = new DynamoDBClient({});

// Get audit log table name from environment
const AUDIT_LOG_TABLE_NAME = process.env.AUDIT_LOG_TABLE_NAME || `${process.env.DYNAMO_TABLE_PREFIX}-AuditLog`;

/**
 * Log an audit event to the audit log table
 * @param {string} eventType - Type of event (polling-event, fhir-request, error)
 * @param {object} details - Event details to log
 * @param {string} userId - User ID (defaults to 'system' for automated processes)
 */
export const logAuditEvent = async (eventType, details, userId = 'system') => {
  try {
    const timestamp = new Date().toISOString();
    const PK = `${timestamp.split('T')[0]}#${eventType}`;
    const SK = `${timestamp}#${Math.random().toString(36).substring(2, 9)}`;

    await dynamoClient.send(new PutItemCommand({
      TableName: AUDIT_LOG_TABLE_NAME,
      Item: marshall({
        PK,
        SK,
        eventType,
        timestamp,
        userId,
        details: JSON.stringify(details)
      })
    }));
  } catch (error) {
    // Don't fail the main operation if audit logging fails
    console.error('Failed to log audit event:', error);
  }
};

/**
 * Log FHIR API request audit event
 * @param {string} method - HTTP method
 * @param {string} endpoint - API endpoint
 * @param {string} status - Response status
 * @param {object} additionalDetails - Additional event details
 */
export const logFhirRequest = async (method, endpoint, status, additionalDetails = {}) => {
  await logAuditEvent('polling-event', {
    action: 'fhir-request',
    method,
    endpoint,
    status,
    ...additionalDetails
  });
};

/**
 * Log polling cycle start
 * @param {object} details - Polling details
 */
export const logPollingStart = async (details = {}) => {
  await logAuditEvent('polling-event', {
    action: 'polling-started',
    ...details
  });
};

/**
 * Log polling cycle completion
 * @param {object} details - Polling completion details
 */
export const logPollingComplete = async (details = {}) => {
  await logAuditEvent('polling-event', {
    action: 'polling-completed',
    ...details
  });
};

/**
 * Log error events
 * @param {Error} error - Error object
 * @param {object} context - Error context
 */
export const logError = async (error, context = {}) => {
  await logAuditEvent('error', {
    error: error.message,
    stack: error.stack,
    ...context
  });
};
