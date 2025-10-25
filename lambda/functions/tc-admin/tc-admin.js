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
  EXECUTION_LOG_TABLE_NAME,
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
  'hourly': 'rate(1 hour)'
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

// Default state machine options
const getDefaultOptions = () => ({
  retrievalOptions: {
    _count: 100,
    maxPages: 10
  },
  rateLimits: {
    enabled: true,
    requestsPerSecond: 10,
    requestsPerMinute: 200,
    burstSize: 15
  },
  enableLogging: false
});

// Polling Configuration Functions
const getPollingConfig = async () => {
  try {
    const response = await ssmClient.send(new GetParametersByPathCommand({
      Path: `${PARAMETER_PREFIX}/polling`,
      Recursive: true
    }));

    const config = {
      // Basic scheduling
      enabled: false,
      frequency: 'hourly',
      
      // Advanced timing options (future)
      startTime: null,
      endTime: null,
      daysOfWeek: [],
      excludeWeekends: false,
      excludeHolidays: false,
      
      // State machine execution options
      options: getDefaultOptions()
    };

    if (response.Parameters) {
      response.Parameters.forEach(param => {
        const key = param.Name.split('/').pop();
        const value = param.Value;

        switch (key) {
          case 'enabled':
            config.enabled = value === 'true';
            break;
          case 'frequency':
            config.frequency = value;
            break;
          case 'startTime':
            config.startTime = value || null;
            break;
          case 'endTime':
            config.endTime = value || null;
            break;
          case 'daysOfWeek':
            config.daysOfWeek = value ? JSON.parse(value) : [];
            break;
          case 'excludeWeekends':
            config.excludeWeekends = value === 'true';
            break;
          case 'excludeHolidays':
            config.excludeHolidays = value === 'true';
            break;
          case 'options':
            try {
              config.options = JSON.parse(value);
            } catch (e) {
              console.error('Failed to parse state machine options:', e);
              config.options = getDefaultOptions();
            }
            break;
        }
      });
    }

    return config;
  } catch (error) {
    console.error('Error getting polling config:', error);
    return {
      enabled: false,
      frequency: 'hourly',
      startTime: null,
      endTime: null,
      daysOfWeek: [],
      excludeWeekends: false,
      excludeHolidays: false,
      options: getDefaultOptions()
    };
  }
};

const setPollingConfig = async (config) => {
  const {
    frequency,
    enabled = true,
    startTime = null,
    endTime = null,
    daysOfWeek = [],
    excludeWeekends = false,
    excludeHolidays = false,
    options = null
  } = config;
  
  // Validate frequency
  if (!Object.keys(POLLING_FREQUENCIES).includes(frequency)) {
    throw new Error(`Invalid polling frequency. Must be one of: ${Object.keys(POLLING_FREQUENCIES).join(', ')}`);
  }

  // Save all configuration parameters
  const parameters = [
    { name: 'frequency', value: frequency, description: 'FHIR polling frequency setting' },
    { name: 'enabled', value: enabled.toString(), description: 'FHIR polling enabled/disabled flag' },
    { name: 'startTime', value: startTime || '', description: 'Start time for polling window (HH:MM format)' },
    { name: 'endTime', value: endTime || '', description: 'End time for polling window (HH:MM format)' },
    { name: 'daysOfWeek', value: JSON.stringify(daysOfWeek), description: 'Days of week to poll (0-6, Sunday=0)' },
    { name: 'excludeWeekends', value: excludeWeekends.toString(), description: 'Exclude weekends from polling' },
    { name: 'excludeHolidays', value: excludeHolidays.toString(), description: 'Exclude holidays from polling' }
  ];
  
  // Add state machine options if provided
  if (options) {
    parameters.push({
      name: 'options',
      value: JSON.stringify(options),
      description: 'State machine execution options (targeting, filters, retrieval, rate limits)'
    });
  }

  await Promise.all(parameters.map(param =>
    ssmClient.send(new PutParameterCommand({
      Name: `${PARAMETER_PREFIX}/polling/${param.name}`,
      Value: param.value,
      Type: 'String',
      Overwrite: true,
      Description: param.description
    }))
  ));

  // Update EventBridge rule with base schedule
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
      scheduleExpression,
      advancedTiming: { startTime, endTime, daysOfWeek, excludeWeekends, excludeHolidays },
      hasStateMachineOptions: !!options
    });

  } catch (error) {
    console.error('Failed to update EventBridge rule:', error);
    // Continue - we've saved the config even if rule update failed
  }

  return { success: true, message: 'Polling configuration saved successfully' };
};

// Execution Log Functions
const getExecutionLogs = async (options = {}) => {
  const { limit = 50, status, startDate, endDate } = options;
  
  try {
    let filterExpression = null;
    let expressionAttributeValues = {};
    let expressionAttributeNames = {};

    // Build filter expression
    const filters = [];
    
    if (status) {
      filters.push('#status = :status');
      expressionAttributeNames['#status'] = 'status';
      expressionAttributeValues[':status'] = status;
    }

    if (startDate) {
      filters.push('startTime >= :startDate');
      expressionAttributeValues[':startDate'] = startDate;
    }

    if (endDate) {
      filters.push('startTime <= :endDate');
      expressionAttributeValues[':endDate'] = endDate;
    }

    if (filters.length > 0) {
      filterExpression = filters.join(' AND ');
    }

    const scanParams = {
      TableName: EXECUTION_LOG_TABLE_NAME,
      Limit: limit
    };

    if (filterExpression) {
      scanParams.FilterExpression = filterExpression;
      scanParams.ExpressionAttributeValues = marshall(expressionAttributeValues);
      if (Object.keys(expressionAttributeNames).length > 0) {
        scanParams.ExpressionAttributeNames = expressionAttributeNames;
      }
    }

    const response = await dynamoClient.send(new ScanCommand(scanParams));
    const items = response.Items.map(item => unmarshall(item));
    
    // Sort by startTime descending (most recent first)
    items.sort((a, b) => new Date(b.startTime) - new Date(a.startTime));

    return {
      executions: items,
      total: items.length,
      hasMore: !!response.LastEvaluatedKey
    };
    
  } catch (error) {
    console.error('Error retrieving execution logs:', error);
    return {
      executions: [],
      total: 0,
      hasMore: false,
      error: error.message
    };
  }
};

// Audit Log Functions
const getAuditLog = async (options = {}) => {
  const { limit = 100, eventType } = options;
  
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
      // Scan all records
      command = new ScanCommand({
        TableName: AUDIT_LOG_TABLE_NAME,
        Limit: limit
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
    const optionsNote = details.hasStateMachineOptions ? ' with custom options' : '';
    return `Polling set to ${details.frequency} (${details.enabled ? 'enabled' : 'disabled'})${optionsNote}`;
  } else if (details.action === 'fhir-request') {
    return `FHIR ${details.method} ${details.endpoint} - ${details.status}`;
  } else if (details.action === 'polling-started') {
    return `FHIR polling cycle started`;
  } else if (details.action === 'polling-completed') {
    return `FHIR polling completed - ${details.recordsProcessed || 0} records`;
  } else if (details.action === 'manual-poll-started') {
    const optionsNote = details.hasOptions ? ' with custom options' : '';
    return `Manual polling started: ${details.executionName}${optionsNote}`;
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

    // Get recent execution logs
    const recentExecutions = await getExecutionLogs({ limit: 5 });
    
    const status = {
      status: pollingConfig.enabled && credentialsConfigured ? 'ready' : 'not-configured',
      polling: {
        enabled: pollingConfig.enabled,
        frequency: pollingConfig.frequency,
        nextSchedule: ruleStatus?.schedule || 'Unknown',
        advancedTiming: {
          startTime: pollingConfig.startTime,
          endTime: pollingConfig.endTime,
          daysOfWeek: pollingConfig.daysOfWeek,
          excludeWeekends: pollingConfig.excludeWeekends,
          excludeHolidays: pollingConfig.excludeHolidays
        },
        options: pollingConfig.options
      },
      credentials: {
        configured: credentialsConfigured
      },
      lastExecution: recentExecutions.executions[0] || null,
      fhirConnected: credentialsConfigured,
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
const startManualPoll = async (runtimeOptions = {}) => {
  try {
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
    
    // Load saved polling configuration
    const savedConfig = await getPollingConfig();
    
    // Merge saved options with any runtime overrides
    const executionOptions = {
      ...savedConfig.options,
      ...runtimeOptions
    };
    
    // Start a new execution
    const executionName = `manual-poll-${Date.now()}`;
    const input = JSON.stringify({ options: executionOptions });
    
    const startResponse = await sfnClient.send(new StartExecutionCommand({
      stateMachineArn: STATE_MACHINE_ARN,
      name: executionName,
      input
    }));
    
    await logAuditEvent('admin-action', {
      action: 'manual-poll-started',
      executionArn: startResponse.executionArn,
      executionName,
      hasOptions: !!executionOptions && Object.keys(executionOptions).length > 0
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

    // Handle CORS preflight requests
    if (method === 'OPTIONS') {
      return {
        statusCode: 200,
        headers: {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-Requested-With,Accept,Origin,Access-Control-Request-Method,Access-Control-Request-Headers',
          'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS,HEAD,PATCH',
          'Access-Control-Allow-Credentials': 'true',
          'Access-Control-Max-Age': '86400'
        },
        body: JSON.stringify({})
      };
    }

    // Route the request to appropriate handler
    if (path === '/api/credentials') {
      if (method === 'GET') {
        const credentials = await getCredentials();
        // Return empty credentials object if none are configured
        response = credentials || { url: '', clientKey: '', secretKey: '' };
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
    } else if (path === '/api/execution-logs') {
      if (method === 'GET') {
        const options = event.queryStringParameters || {};
        response = await getExecutionLogs(options);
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
          'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-Requested-With,Accept,Origin,Access-Control-Request-Method,Access-Control-Request-Headers',
          'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS,HEAD,PATCH',
          'Access-Control-Allow-Credentials': 'true',
          'Access-Control-Max-Age': '86400'
        },
        body: JSON.stringify({ error: 'Endpoint not found' })
      };
    }

    return {
      statusCode: 200,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-Requested-With,Accept,Origin,Access-Control-Request-Method,Access-Control-Request-Headers',
        'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS,HEAD,PATCH',
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Max-Age': '86400'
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
        'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-Requested-With,Accept,Origin,Access-Control-Request-Method,Access-Control-Request-Headers',
        'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS,HEAD,PATCH',
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Max-Age': '86400'
      },
      body: JSON.stringify({ 
        error: 'Internal server error',
        message: error.message 
      })
    };
  }
};
