# Advanced Polling Features - Implementation Guide

## Overview

This document describes the advanced polling options feature that allows administrators to configure detailed parameters for the FHIR data polling state machine through the admin UI.

## What Was Implemented

### 1. Backend API (`lambda/functions/tc-admin/tc-admin.js`)

Created a comprehensive admin API with the following endpoints:

#### Existing Endpoints (Enhanced)
- `GET /api/credentials` - Get FHIR API credentials
- `POST /api/credentials` - Set FHIR API credentials
- `GET /api/polling-config` - Get polling configuration (**enhanced with options**)
- `POST /api/polling-config` - Set polling configuration (**enhanced with options**)
- `GET /api/status` - Get system status
- `POST /api/poll` - Trigger manual poll
- `GET /api/audit-log` - Get audit log

#### New Endpoints
- `GET /api/execution-logs` - Get state machine execution history with filtering
  - Query params: `limit`, `status`, `startDate`, `endDate`

### 2. Frontend Components

#### Created Components

**`AdvancedPollingOptions.tsx`** - Main configuration component for state machine options:
- **Targeting Section**
  - Organization IDs (filter to specific organizations)
  - Patient IDs (filter to specific patients)
  - Skip Org Iteration flag
  
- **Filters Section**
  - Date Range (start/end dates)
  - Modified Since (only get recently modified resources)
  - Resource Filters (future: filter specific resource types)
  
- **Retrieval Options**
  - Page Size (_count): 1-1000 resources per page
  - Max Pages: limit pagination depth
  
- **Rate Limits**
  - Enable/disable rate limiting
  - Requests per second
  - Requests per minute
  - Burst size
  
- **Logging Options**
  - Enable verbose logging to CloudWatch

**`ExecutionHistory.tsx`** - Display execution logs:
- Table view of recent executions
- Expandable rows showing:
  - Input options used
  - Statistics (requests, orgs, patients, observations)
  - Errors (if any)
  - Output data
- Status chips (success/error/running)
- Duration calculation
- Refresh button

### 3. Lambda Layer Updates

Added missing AWS SDK dependencies to `aws-services` layer:
- `@aws-sdk/client-ssm` - For parameter store access
- `@aws-sdk/client-sfn` - For state machine control
- `@aws-sdk/util-dynamodb` - For DynamoDB marshalling

## State Machine Options Structure

The polling options are passed as the `input` to the state machine execution:

```json
{
  "options": {
    "targeting": {
      "organizationIds": [3401, 3402],
      "patientIds": [2182222, 2475907],
      "skipOrgIteration": false
    },
    "filters": {
      "dateRange": {
        "start": "2025-10-01",
        "end": "2025-10-31"
      },
      "resourceFilters": {
        "Observation": {
          "category": "vital-signs,laboratory",
          "status": "final"
        }
      },
      "modifiedSince": "2025-10-15"
    },
    "retrievalOptions": {
      "_count": 100,
      "maxPages": 10
    },
    "rateLimits": {
      "enabled": true,
      "requestsPerSecond": 10,
      "requestsPerMinute": 200,
      "burstSize": 15
    },
    "outputConfig": {
      "type": "cloudwatch",
      "logGroupName": "/aws/tc-admin/patient-data-sync",
      "logStreamName": "execution-123"
    },
    "enableLogging": false
  }
}
```

## ✅ Implementation Complete

All features have been implemented and deployed to the temp environment.

## Backend Integration (COMPLETED)

#### Update `tc-admin.js` API

The current implementation stores basic polling config in SSM Parameters:
```
/tc-admin/polling/enabled
/tc-admin/polling/frequency
```

**Needs Update:**
Add storage for the full options object:
```
/tc-admin/polling/options
```

Store as JSON string in a single SSM parameter, or create nested structure:
```
/tc-admin/polling/options/targeting
/tc-admin/polling/options/filters
/tc-admin/polling/options/retrievalOptions
/tc-admin/polling/options/rateLimits
```

#### Update `getPollingConfig()` function
```javascript
const getPollingConfig = async () => {
  // ... existing code ...
  
  // Add: Load options from SSM
  const optionsParam = await ssmClient.send(new GetParameterCommand({
    Name: `${PARAMETER_PREFIX}/polling/options`
  })).catch(() => null);
  
  config.options = optionsParam?.Parameter?.Value 
    ? JSON.parse(optionsParam.Parameter.Value) 
    : getDefaultOptions();
    
  return config;
};
```

#### Update `setPollingConfig()` function
```javascript
const setPollingConfig = async (config) => {
  // ... existing code ...
  
  // Add: Save options to SSM
  if (config.options) {
    await ssmClient.send(new PutParameterCommand({
      Name: `${PARAMETER_PREFIX}/polling/options`,
      Value: JSON.stringify(config.options),
      Type: 'String',
      Overwrite: true,
      Description: 'State machine execution options'
    }));
  }
  
  // ... rest of code ...
};
```

#### Update `startManualPoll()` function
```javascript
const startManualPoll = async (options = {}) => {
  // Load saved options from SSM
  const savedConfig = await getPollingConfig();
  
  // Merge with any runtime overrides
  const executionOptions = {
    ...savedConfig.options,
    ...options
  };
  
  const input = JSON.stringify({ options: executionOptions });
  
  // Start execution with merged options
  await sfnClient.send(new StartExecutionCommand({
    stateMachineArn: STATE_MACHINE_ARN,
    name: executionName,
    input
  }));
};
```

### 2. Frontend Integration

#### Update `PollingConfiguration.tsx`

Add the advanced options component:

```typescript
import AdvancedPollingOptions from './AdvancedPollingOptions'

const PollingConfiguration = () => {
  const [formData, setFormData] = useState({
    frequency: POLLING_FREQUENCIES.HOURLY,
    enabled: true,
    options: {} // Add options field
  })
  
  // ... rest of component ...
  
  return (
    <Paper sx={{ p: 3 }}>
      {/* ... existing frequency and enabled controls ... */}
      
      {/* Add advanced options */}
      <Box sx={{ mt: 3 }}>
        <AdvancedPollingOptions
          options={formData.options}
          onChange={(options) => setFormData(prev => ({ ...prev, options }))}
          disabled={saving || polling}
        />
      </Box>
      
      {/* ... save button ... */}
    </Paper>
  )
}
```

#### Update `App.tsx`

Add the execution history component:

```typescript
import ExecutionHistory from './components/ExecutionHistory'

function AppContent() {
  return (
    <Container maxWidth="lg" sx={{ py: 4 }}>
      <MainCard>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <ApiKeyConfiguration />
          <PollingConfiguration />
          <ExecutionHistory />  {/* Add this */}
          <AuditLog />
        </Box>
      </MainCard>
    </Container>
  )
}
```

#### Update `api.ts` Service

Add method to get execution logs:

```typescript
export const apiService = {
  // ... existing methods ...
  
  // Execution Logs
  async getExecutionLogs(options: { 
    limit?: number
    status?: string
    startDate?: string
    endDate?: string
  } = {}): Promise<any> {
    const params = new URLSearchParams();
    if (options.limit) params.append('limit', options.limit.toString());
    if (options.status) params.append('status', options.status);
    if (options.startDate) params.append('startDate', options.startDate);
    if (options.endDate) params.append('endDate', options.endDate);
    
    return await apiClient.get(`/execution-logs?${params.toString()}`);
  }
};
```

### 3. CDK/Infrastructure Updates

#### Update `lambda-functions.js`

Add the tc-admin function:

```javascript
// Create TC Admin API function
const tcAdminFunction = createFunction(this, {
  functionName: 'tc-admin',
  handler: 'tc-admin.tcAdmin',
  timeout: Duration.seconds(30),
  environment: {
    AUDIT_LOG_TABLE_NAME: tables.auditLog.tableName,
    EXECUTION_LOG_TABLE_NAME: tables.executionLog.tableName,
    SECRET_ID: tcAuth.secret.secretName,
    PARAMETER_PREFIX: `/tc-admin/${envName}`,
    EVENTBRIDGE_RULE_NAME: pollingRule.ruleName,
    STATE_MACHINE_ARN: stateMachine.stateMachineArn,
    AWS_REGION: Stack.of(this).region
  },
  layers: [
    layers.awsServices,
    layers.coreUtilities
  ]
});

// Grant permissions
tables.auditLog.grantReadWriteData(tcAdminFunction);
tables.executionLog.grantReadData(tcAdminFunction);
tcAuth.secret.grantRead(tcAdminFunction);
tcAuth.secret.grantWrite(tcAdminFunction);

// Grant SSM parameter access
tcAdminFunction.addToRolePolicy(new PolicyStatement({
  actions: [
    'ssm:GetParameter',
    'ssm:GetParametersByPath',
    'ssm:PutParameter'
  ],
  resources: [`arn:aws:ssm:${Stack.of(this).region}:${Stack.of(this).account}:parameter/tc-admin/${envName}/*`]
}));

// Grant EventBridge rule access
tcAdminFunction.addToRolePolicy(new PolicyStatement({
  actions: [
    'events:DescribeRule',
    'events:PutRule',
    'events:EnableRule',
    'events:DisableRule'
  ],
  resources: [pollingRule.ruleArn]
}));

// Grant Step Functions access
stateMachine.grantStartExecution(tcAdminFunction);
stateMachine.grantRead(tcAdminFunction);
```

#### Update API Gateway

Add tc-admin as an API endpoint in `api-pattern.js` or wherever the API is defined.

### 4. Testing

Create test scripts to verify:
1. Saving/loading polling options via API
2. Manual poll trigger with custom options
3. Execution log retrieval with filters
4. UI components render and update correctly
5. End-to-end: Save options → Trigger poll → View execution log

## Usage Examples

### Example 1: Target Specific Organizations

```json
{
  "frequency": "hourly",
  "enabled": true,
  "options": {
    "targeting": {
      "organizationIds": [3401]
    },
    "retrievalOptions": {
      "_count": 100,
      "maxPages": 5
    }
  }
}
```

### Example 2: Get Recent Changes Only

```json
{
  "frequency": "15min",
  "enabled": true,
  "options": {
    "filters": {
      "modifiedSince": "2025-10-20",
      "dateRange": {
        "start": "2025-10-01"
      }
    },
    "rateLimits": {
      "enabled": true,
      "requestsPerSecond": 10
    }
  }
}
```

### Example 3: Direct Patient Query

```json
{
  "frequency": "5min",
  "enabled": false,
  "options": {
    "targeting": {
      "patientIds": [2182222, 2475907],
      "skipOrgIteration": true
    },
    "filters": {
      "dateRange": {
        "start": "2025-10-01",
        "end": "2025-10-31"
      }
    },
    "retrievalOptions": {
      "_count": 100,
      "maxPages": 3
    }
  }
}
```

## References

- State machine input examples: `docs/examples/state-machine-input-*.json`
- Options validator: `lambda/layers/core-utilities/nodejs/lib/options-validator.js`
- State machine construct: `lib/constructs/polling-state-machine.js`
