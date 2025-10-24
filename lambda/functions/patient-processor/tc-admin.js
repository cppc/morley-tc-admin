import { SecretsManagerClient, GetSecretValueCommand, PutSecretValueCommand, CreateSecretCommand, DescribeSecretCommand } from "@aws-sdk/client-secrets-manager";
import { SSMClient, GetParameterCommand, PutParameterCommand, GetParametersByPathCommand } from "@aws-sdk/client-ssm";
import { EventBridgeClient, DescribeRuleCommand, PutRuleCommand, EnableRuleCommand, DisableRuleCommand } from "@aws-sdk/client-eventbridge";
import { SFNClient, StartExecutionCommand, ListExecutionsCommand } from "@aws-sdk/client-sfn";
import { DynamoDBClient, QueryCommand, PutItemCommand, ScanCommand } from "@aws-sdk/client-dynamodb";
import { marshall, unmarshall } from "@aws-sdk/util-dynamodb";

// Initialize AWS SDK clients
const secretsClient = new SecretsManagerClient({});
const ssmClient = new SSMClient({});
const eventBridgeClient = new EventBridgeClient({});
const sfnClient = new SFNClient({});
const dynamoClient = new DynamoDBClient({});

// Environment variables
const {
  AUDIT_LOG_TABLE_NAME,
  SECRET_ID,
  PARAMETER_PREFIX,
  EVENTBRIDGE_RULE_NAME,
  STATE_MACHINE_ARN,
  AWS_REGION
} = process.env;

// Polling frequency mappings
const POLLING_FREQUENCIES = {
  '5min': 'rate(5 minutes)',
  '10min': 'rate(10 minutes)',
  '15min': 'rate(15 minutes)',
  '30min': 'rate(30 minutes)',
  'hourly': 'rate(1 hour)',
  'daily': 'cron(0 0 * * ? *)'  // Daily at midnight UTC
};

// Audit logging helper
const logAuditEvent = async (eventType, details, userId = 'system') => {
  const timestamp = new Date().toISOString();
  const PK = `${timestamp.split('T')[0]}#${eventType}`;
  const SK = `${timestamp}#${Math.random().toString(36).substr(2, 9)}`;

  try {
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
    console.error('Failed to log audit event:', error);
  }
};

// Credentials Management Functions
const getCredentials = async () => {
  try {
    const command = new GetSecretValueCommand({ SecretId: SECRET_ID });
    const response = await secretsClient.send(command);

    if (response.SecretString) {
      const credentials = JSON.parse(response.SecretString);

      // Translate from internal format to frontend format
      // Internal: clientId/clientSecret (for existing FHIR functions)
      // Frontend: clientKey/secretKey
      return {
        url: credentials.url,
        clientKey: credentials.clientId, // Translate clientId -> clientKey for frontend
        secretKey: '***' // Masked for security
      };
    }

    return null;
  } catch (error) {
    if (error.name === 'ResourceNotFoundException') {
      return null; // Secret doesn't exist yet
    }
    throw error;
  }
};

const setCredentials = async (credentials) => {
  const { url, clientKey, secretKey } = credentials;

  // Validate required fields
  if (!url || !clientKey || !secretKey) {
    throw new Error('All credential fields (url, clientKey, secretKey) are required');
  }

  // Translate from frontend format to internal format
  // Frontend: clientKey/secretKey -> Internal: clientId/clientSecret (for existing FHIR functions)
  const secretValue = JSON.stringify({
    url,
    clientId: clientKey,     // Translate clientKey -> clientId for FHIR functions
    clientSecret: secretKey  // Translate secretKey -> clientSecret for FHIR functions
  });

  try {
    // Try to update existing secret first
    await secretsClient.send(new PutSecretValueCommand({
      SecretId: SECRET_ID,
      SecretString: secretValue
    }));
  } catch (error) {
    if (error.name === 'ResourceNotFoundException') {
      // Create secret if it doesn't exist
      await secretsClient.send(new CreateSecretCommand({
        Name: SECRET_ID,
        SecretString: secretValue,
        Description: 'FHIR API credentials for Thoroughcare integration'
      }));
    } else {
      throw error;
    }
  }

  await logAuditEvent('admin-action', {
    action: 'credentials-updated',
    url: url,
    clientId: clientKey  // Log as clientId (internal format) but value comes from clientKey (frontend format)
    // Don't log the secret key
  });

  return { success: true, message: 'Credentials saved successfully' };
};

// Polling Configuration Functions
// const getPollingConfig = async () => {
//   try {
//     const parameterName = `${PARAMETER_PREFIX}/polling-frequency`;
//     const enabledParameterName = `${PARAMETER_PREFIX}/polling-enabled`;
//
//     const [frequencyResponse, enabledResponse] = await Promise.all([
//       ssmClient.send(new GetParameterCommand({ Name: parameterName })).catch(() => null),
//       ssmClient.send(new GetParameterCommand({ Name: enabledParameterName })).catch(() => null)
//     ]);
//
//     const frequency = frequencyResponse?.Parameter?.Value || 'hourly';
//     const enabled = enabledResponse?.Parameter?.Value === 'true';
//
//     return { frequency, enabled };
//   } catch (error) {
//     console.error('Error getting polling config:', error);
//     return { frequency: 'hourly', enabled: false };
//   }
// };
const getPollingConfig = async () => {
  try {
    const parameterName = `${PARAMETER_PREFIX}/polling-frequency`;
    const enabledParameterName = `${PARAMETER_PREFIX}/polling-enabled`;

    // Get configuration from SSM parameters AND EventBridge rule
    const [frequencyResponse, enabledResponse, ruleResponse] = await Promise.allSettled([
      ssmClient.send(new GetParameterCommand({ Name: parameterName })),
      ssmClient.send(new GetParameterCommand({ Name: enabledParameterName })),
      eventBridgeClient.send(new DescribeRuleCommand({ Name: EVENTBRIDGE_RULE_NAME }))
    ]);

    // Extract frequency from SSM parameter (or default)
    const frequency = frequencyResponse.status === 'fulfilled'
      ? frequencyResponse.value.Parameter?.Value || 'hourly'
      : 'hourly';

    // Get enabled state from SSM parameter (or default to false)
    const ssmEnabled = enabledResponse.status === 'fulfilled'
      ? enabledResponse.value.Parameter?.Value === 'true'
      : false;

    // Get ACTUAL enabled state from EventBridge rule
    const ruleEnabled = ruleResponse.status === 'fulfilled'
      ? ruleResponse.value.State === 'ENABLED'
      : false;

    // Log if there's a mismatch between SSM and EventBridge
    if (ssmEnabled !== ruleEnabled) {
      console.warn(`🔄 Polling config mismatch detected:`, {
        ssmEnabled,
        ruleEnabled,
        ruleState: ruleResponse.status === 'fulfilled' ? ruleResponse.value.State : 'ERROR',
        frequency
      });

      // Log audit event for the mismatch
      await logAuditEvent('system-warning', {
        issue: 'polling-config-mismatch',
        ssmEnabled,
        ruleEnabled,
        ruleState: ruleResponse.status === 'fulfilled' ? ruleResponse.value.State : 'ERROR'
      });
    }

    // Return the ACTUAL state (EventBridge rule takes precedence)
    // This ensures the frontend shows what's really happening
    return {
      frequency,
      enabled: ruleEnabled, // Use rule state as source of truth
      configMismatch: ssmEnabled !== ruleEnabled, // Flag for admin awareness
      ssmEnabled,  // Include both for debugging
      ruleEnabled
    };
  } catch (error) {
    console.error('Error getting polling config:', error);

    // Log audit event for the error
    await logAuditEvent('error', {
      action: 'get-polling-config-failed',
      error: error.message
    });

    return { frequency: 'hourly', enabled: false, error: error.message };
  }
};

const setPollingConfig = async (config) => {
  const { frequency, enabled = true } = config;

  // Validate frequency
  if (!Object.keys(POLLING_FREQUENCIES).includes(frequency)) {
    throw new Error(`Invalid polling frequency. Must be one of: ${Object.keys(POLLING_FREQUENCIES).join(', ')}`);
  }

  // Save configuration to Parameter Store
  const frequencyParam = `${PARAMETER_PREFIX}/polling-frequency`;
  const enabledParam = `${PARAMETER_PREFIX}/polling-enabled`;

  await Promise.all([
    ssmClient.send(new PutParameterCommand({
      Name: frequencyParam,
      Value: frequency,
      Type: 'String',
      Overwrite: true,
      Description: 'FHIR polling frequency setting'
    })),
    ssmClient.send(new PutParameterCommand({
      Name: enabledParam,
      Value: enabled.toString(),
      Type: 'String',
      Overwrite: true,
      Description: 'FHIR polling enabled/disabled flag'
    }))
  ]);

  // Update EventBridge rule
  try {
    const scheduleExpression = POLLING_FREQUENCIES[frequency];

    await eventBridgeClient.send(new PutRuleCommand({
      Name: EVENTBRIDGE_RULE_NAME,
      ScheduleExpression: scheduleExpression,
      Description: `Schedule polling for patient data - ${frequency}`,
      State: enabled ? 'ENABLED' : 'DISABLED'
    }));

    await logAuditEvent('admin-action', {
      action: 'polling-config-updated',
      frequency,
      enabled,
      scheduleExpression
    });

  } catch (error) {
    console.error('Failed to update EventBridge rule:', error);
    // Continue - we've saved the config even if rule update failed
  }

  return { success: true, message: 'Polling configuration saved successfully' };
};

// Audit Log Functions
const getAuditLog = async (options = {}) => {
  let { limit = 100, eventType } = options;
  limit = Number(limit);
  try {
    let command;

    if (eventType) {
      // Query by event type using GSI1
      command = new QueryCommand({
        TableName: AUDIT_LOG_TABLE_NAME,
        IndexName: 'GSI1',
        KeyConditionExpression: 'eventType = :eventType',
        ExpressionAttributeValues: marshall({
          ':eventType': eventType
        }),
        ScanIndexForward: false, // Most recent first
        Limit: limit
      });
    } else {
      // Use scan with better performance settings
      command = new ScanCommand({
        TableName: AUDIT_LOG_TABLE_NAME,
        Limit: limit,
        // Add filter to only get recent records (last 30 days) to improve performance
        FilterExpression: '#ts > :cutoff',
        ExpressionAttributeNames: {
          '#ts': 'timestamp'
        },
        ExpressionAttributeValues: marshall({
          ':cutoff': new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()
        })
      });
    }

    const response = await dynamoClient.send(command);
    const items = response.Items.map(item => unmarshall(item));

    // Sort by timestamp descending
    items.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

    // Format for frontend display
    const logEntries = items.map(item => {
      const details = typeof item.details === 'string' ? JSON.parse(item.details) : item.details;
      const timestamp = new Date(item.timestamp).toLocaleString();

      return `[${timestamp}] ${item.eventType}: ${formatAuditDetails(details)}`;
    });

    return {
      logs: logEntries.join('\n'),
      total: items.length,
      hasMore: !!response.LastEvaluatedKey
    };

  } catch (error) {
    console.error('Error retrieving audit log:', error);
    return {
      logs: `[${new Date().toLocaleString()}] Error retrieving audit log: ${error.message}`,
      total: 0,
      hasMore: false
    };
  }
};

// Helper function to format audit details for display
const formatAuditDetails = (details) => {
  if (details.action === 'credentials-updated') {
    return `Credentials updated for ${details.url}`;
  } else if (details.action === 'polling-config-updated') {
    return `Polling set to ${details.frequency} (${details.enabled ? 'enabled' : 'disabled'})`;
  } else if (details.action === 'fhir-request') {
    return `FHIR ${details.method} ${details.endpoint} - ${details.status}`;
  } else if (details.action === 'polling-started') {
    return `FHIR polling cycle started`;
  } else if (details.action === 'polling-completed') {
    return `FHIR polling completed - ${details.recordsProcessed || 0} records`;
  } else if (details.action === 'manual-poll-started') {
    return `Manual polling started: ${details.executionName}`;
  } else if (details.action === 'manual-poll-failed') {
    return `Manual polling failed: ${details.error}`;
  }

  return JSON.stringify(details);
};

// System Status Functions
const getSystemStatus = async () => {
  try {
    // Get polling configuration
    const pollingConfig = await getPollingConfig();

    // Get EventBridge rule status
    let ruleStatus = null;
    try {
      const ruleResponse = await eventBridgeClient.send(new DescribeRuleCommand({
        Name: EVENTBRIDGE_RULE_NAME
      }));
      ruleStatus = {
        state: ruleResponse.State,
        schedule: ruleResponse.ScheduleExpression,
        description: ruleResponse.Description
      };
    } catch (error) {
      console.error('Error getting rule status:', error);
    }

    // Check if credentials are configured
    const credentials = await getCredentials();
    const credentialsConfigured = !!credentials;

    // Get recent audit events to determine last activity
    const recentAudit = await getAuditLog({ limit: 10, eventType: 'polling-event' });

    const status = {
      status: pollingConfig.enabled && credentialsConfigured ? 'ready' : 'not-configured',
      polling: {
        enabled: pollingConfig.enabled,
        frequency: pollingConfig.frequency,
        nextSchedule: ruleStatus?.schedule || 'Unknown'
      },
      credentials: {
        configured: credentialsConfigured
      },
      lastActivity: recentAudit.total > 0 ? 'Recent activity found' : 'No recent activity',
      fhirConnected: credentialsConfigured, // Will be updated when we test connections
      errors: []
    };

    if (!credentialsConfigured) {
      status.errors.push('FHIR API credentials not configured');
    }

    if (!pollingConfig.enabled) {
      status.errors.push('Polling is disabled');
    }

    return status;

  } catch (error) {
    console.error('Error getting system status:', error);
    return {
      status: 'error',
      error: error.message,
      polling: { enabled: false },
      credentials: { configured: false },
      fhirConnected: false,
      errors: [error.message]
    };
  }
};

// Manual Polling Functions
const startManualPoll = async (options = {}) => {
  try {
    const { log = false } = options;

    // Check if there's already a running execution
    const listResponse = await sfnClient.send(new ListExecutionsCommand({
      stateMachineArn: STATE_MACHINE_ARN,
      statusFilter: 'RUNNING',
      maxResults: 1
    }));

    if (listResponse.executions && listResponse.executions.length > 0) {
      return {
        success: false,
        message: 'Polling is already running',
        executionArn: listResponse.executions[0].executionArn,
        startDate: listResponse.executions[0].startDate
      };
    }

    // Start a new execution
    const executionName = `manual-poll-${Date.now()}`;
    const input = JSON.stringify({options: { log }});

    const startResponse = await sfnClient.send(new StartExecutionCommand({
      stateMachineArn: STATE_MACHINE_ARN,
      name: executionName,
      input
    }));

    await logAuditEvent('admin-action', {
      action: 'manual-poll-started',
      executionArn: startResponse.executionArn,
      executionName,
      log
    });

    return {
      success: true,
      message: 'Manual polling started successfully',
      executionArn: startResponse.executionArn,
      executionName,
      startDate: startResponse.startDate
    };

  } catch (error) {
    console.error('Error starting manual poll:', error);

    await logAuditEvent('error', {
      action: 'manual-poll-failed',
      error: error.message,
      stateMachineArn: STATE_MACHINE_ARN
    });

    throw error;
  }
};

// Export the function handler
export const tcAdmin = async (event) => {
  console.log('🔧 TC Admin API Handler:', {
    path: event.path,
    method: event.httpMethod,
    requestId: event.requestContext?.requestId
  });

  const method = event.httpMethod;
  const path = event.path;

  try {
    let response;

    // Route the request to appropriate handler
    if (path === '/api/credentials') {
      if (method === 'GET') {
        response = await getCredentials();
      } else if (method === 'POST') {
        const credentials = JSON.parse(event.body);
        response = await setCredentials(credentials);
      }
    } else if (path === '/api/polling-config') {
      if (method === 'GET') {
        response = await getPollingConfig();
      } else if (method === 'POST') {
        const config = JSON.parse(event.body);
        response = await setPollingConfig(config);
      }
    } else if (path === '/api/audit-log') {
      if (method === 'GET') {
        const options = event.queryStringParameters || {};
        response = await getAuditLog(options);
      }
    } else if (path === '/api/status') {
      if (method === 'GET') {
        response = await getSystemStatus();
      }
    } else if (path === '/api/poll') {
      if (method === 'POST') {
        const options = event.body ? JSON.parse(event.body) : {};
        response = await startManualPoll(options);
      }
    }

    if (!response) {
      return {
        statusCode: 404,
        headers: {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Headers': 'Content-Type',
          'Access-Control-Allow-Methods': 'GET,POST,OPTIONS'
        },
        body: JSON.stringify({ error: 'Endpoint not found' })
      };
    }

    return {
      statusCode: 200,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Allow-Methods': 'GET,POST,OPTIONS'
      },
      body: JSON.stringify(response)
    };

  } catch (error) {
    console.error('TC Admin API Error:', error);

    await logAuditEvent('error', {
      path,
      method,
      error: error.message,
      stack: error.stack
    });

    return {
      statusCode: 500,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Allow-Methods': 'GET,POST,OPTIONS'
      },
      body: JSON.stringify({
        error: 'Internal server error',
        message: error.message
      })
    };
  }
};
