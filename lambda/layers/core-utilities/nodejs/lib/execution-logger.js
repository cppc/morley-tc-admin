/**
 * Execution Logger Service
 * Tracks state machine execution lifecycle in DynamoDB
 */

import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand, UpdateCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';

const client = new DynamoDBClient({});
const docClient = DynamoDBDocumentClient.from(client);

/**
 * Log execution start
 * @param {string} executionId - Execution ID
 * @param {object} input - Execution input options
 * @param {string} tableName - DynamoDB table name
 */
export async function logExecutionStart(executionId, input, tableName) {
  const timestamp = new Date().toISOString();
  const datePartition = timestamp.split('T')[0]; // YYYY-MM-DD
  
  const item = {
    executionId,
    timestamp,
    status: 'RUNNING',
    startTime: timestamp,
    datePartition,
    input: input || {},
    targeting: input?.targeting || null,
    filters: input?.filters || null,
    metrics: {
      requests: 0,
      organizations: 0,
      patients: 0,
      observations: 0,
      pagesRetrieved: 0,
      errors: 0
    },
    events: [
      {
        timestamp,
        event: 'STARTED',
        details: {}
      }
    ]
  };
  
  await docClient.send(new PutCommand({
    TableName: tableName,
    Item: item
  }));
  
  console.log(`📊 Execution log created: ${executionId}`);
  return item;
}

/**
 * Log execution progress event
 * @param {string} executionId - Execution ID
 * @param {string} eventName - Event name
 * @param {object} details - Event details
 * @param {string} tableName - DynamoDB table name
 */
export async function logExecutionEvent(executionId, eventName, details, tableName) {
  const timestamp = new Date().toISOString();
  
  await docClient.send(new UpdateCommand({
    TableName: tableName,
    Key: { executionId, timestamp: timestamp },
    UpdateExpression: 'SET events = list_append(if_not_exists(events, :empty_list), :new_event)',
    ExpressionAttributeValues: {
      ':empty_list': [],
      ':new_event': [{
        timestamp,
        event: eventName,
        details: details || {}
      }]
    }
  }));
  
  console.log(`📊 Event logged: ${eventName} for ${executionId}`);
}

/**
 * Update execution metrics
 * @param {string} executionId - Execution ID
 * @param {object} metrics - Metrics to update
 * @param {string} tableName - DynamoDB table name
 */
export async function updateExecutionMetrics(executionId, metrics, tableName) {
  const timestamp = new Date().toISOString();
  
  const updateExpressions = [];
  const expressionAttributeValues = {};
  
  // Build update expression dynamically
  Object.entries(metrics).forEach(([key, value]) => {
    updateExpressions.push(`metrics.#${key} = :${key}`);
    expressionAttributeValues[`:${key}`] = value;
  });
  
  const expressionAttributeNames = {};
  Object.keys(metrics).forEach(key => {
    expressionAttributeNames[`#${key}`] = key;
  });
  
  await docClient.send(new UpdateCommand({
    TableName: tableName,
    Key: { executionId, timestamp },
    UpdateExpression: `SET ${updateExpressions.join(', ')}`,
    ExpressionAttributeNames: expressionAttributeNames,
    ExpressionAttributeValues: expressionAttributeValues
  }));
  
  console.log(`📊 Metrics updated for ${executionId}:`, metrics);
}

/**
 * Log execution completion (success)
 * @param {string} executionId - Execution ID
 * @param {object} finalMetrics - Final execution metrics
 * @param {string} tableName - DynamoDB table name
 */
export async function logExecutionSuccess(executionId, finalMetrics, tableName) {
  const timestamp = new Date().toISOString();
  const startTime = await getExecutionStartTime(executionId, tableName);
  const duration = startTime ? new Date(timestamp) - new Date(startTime) : null;
  
  await docClient.send(new UpdateCommand({
    TableName: tableName,
    Key: { executionId, timestamp },
    UpdateExpression: 'SET #status = :status, endTime = :endTime, duration = :duration, metrics = :metrics, events = list_append(if_not_exists(events, :empty_list), :completion_event)',
    ExpressionAttributeNames: {
      '#status': 'status'
    },
    ExpressionAttributeValues: {
      ':status': 'SUCCEEDED',
      ':endTime': timestamp,
      ':duration': duration,
      ':metrics': finalMetrics,
      ':empty_list': [],
      ':completion_event': [{
        timestamp,
        event: 'COMPLETED',
        details: { finalMetrics }
      }]
    }
  }));
  
  console.log(`✅ Execution completed: ${executionId} (${duration}ms)`);
}

/**
 * Log execution failure
 * @param {string} executionId - Execution ID
 * @param {object} error - Error details
 * @param {string} tableName - DynamoDB table name
 */
export async function logExecutionFailure(executionId, error, tableName) {
  const timestamp = new Date().toISOString();
  const startTime = await getExecutionStartTime(executionId, tableName);
  const duration = startTime ? new Date(timestamp) - new Date(startTime) : null;
  
  await docClient.send(new UpdateCommand({
    TableName: tableName,
    Key: { executionId, timestamp },
    UpdateExpression: 'SET #status = :status, endTime = :endTime, duration = :duration, #error = :error, events = list_append(if_not_exists(events, :empty_list), :failure_event)',
    ExpressionAttributeNames: {
      '#status': 'status',
      '#error': 'error'
    },
    ExpressionAttributeValues: {
      ':status': 'FAILED',
      ':endTime': timestamp,
      ':duration': duration,
      ':error': {
        message: error.message || 'Unknown error',
        state: error.state || 'Unknown',
        cause: error.cause || error.message
      },
      ':empty_list': [],
      ':failure_event': [{
        timestamp,
        event: 'FAILED',
        details: { error }
      }]
    }
  }));
  
  console.log(`❌ Execution failed: ${executionId} - ${error.message}`);
}

/**
 * Get execution start time
 * @param {string} executionId - Execution ID
 * @param {string} tableName - DynamoDB table name
 * @returns {string|null} Start time or null
 */
async function getExecutionStartTime(executionId, tableName) {
  try {
    const result = await docClient.send(new QueryCommand({
      TableName: tableName,
      KeyConditionExpression: 'executionId = :id',
      ExpressionAttributeValues: {
        ':id': executionId
      },
      Limit: 1
    }));
    
    return result.Items?.[0]?.startTime || null;
  } catch (error) {
    console.error('Error fetching start time:', error);
    return null;
  }
}

/**
 * Query executions by status
 * @param {string} status - Status to query (RUNNING, SUCCEEDED, FAILED)
 * @param {number} limit - Max results
 * @param {string} tableName - DynamoDB table name
 * @returns {Array} Execution logs
 */
export async function queryExecutionsByStatus(status, limit = 20, tableName) {
  const result = await docClient.send(new QueryCommand({
    TableName: tableName,
    IndexName: 'status-timestamp-index',
    KeyConditionExpression: '#status = :status',
    ExpressionAttributeNames: {
      '#status': 'status'
    },
    ExpressionAttributeValues: {
      ':status': status
    },
    Limit: limit,
    ScanIndexForward: false  // Newest first
  }));
  
  return result.Items || [];
}

/**
 * Query executions by date range
 * @param {string} datePartition - Date in YYYY-MM-DD format
 * @param {string} startTime - Optional start time filter
 * @param {number} limit - Max results
 * @param {string} tableName - DynamoDB table name
 * @returns {Array} Execution logs
 */
export async function queryExecutionsByDate(datePartition, startTime = null, limit = 50, tableName) {
  const params = {
    TableName: tableName,
    IndexName: 'startTime-index',
    KeyConditionExpression: 'datePartition = :date',
    ExpressionAttributeValues: {
      ':date': datePartition
    },
    Limit: limit,
    ScanIndexForward: false
  };
  
  if (startTime) {
    params.KeyConditionExpression += ' AND startTime >= :startTime';
    params.ExpressionAttributeValues[':startTime'] = startTime;
  }
  
  const result = await docClient.send(new QueryCommand(params));
  return result.Items || [];
}

/**
 * Get execution log by ID
 * @param {string} executionId - Execution ID
 * @param {string} tableName - DynamoDB table name
 * @returns {object|null} Execution log
 */
export async function getExecutionLog(executionId, tableName) {
  const result = await docClient.send(new QueryCommand({
    TableName: tableName,
    KeyConditionExpression: 'executionId = :id',
    ExpressionAttributeValues: {
      ':id': executionId
    },
    Limit: 1
  }));
  
  return result.Items?.[0] || null;
}

export default {
  logExecutionStart,
  logExecutionEvent,
  updateExecutionMetrics,
  logExecutionSuccess,
  logExecutionFailure,
  queryExecutionsByStatus,
  queryExecutionsByDate,
  getExecutionLog
};
