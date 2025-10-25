# Phase 1 Implementation: Foundation - Canonical State & Output Routing

## Overview
Phase 1 establishes the foundation for the enhanced ThoroughCare Patient Data Polling system with standardized state management and flexible output routing.

## Completed Components

### 1. Canonical State Structure
**Location**: `lambda/layers/core-utilities/nodejs/core-utilities/state-utils.js`

**State Schema**:
```javascript
{
  executionId: string,        // Unique execution identifier (ULID)
  startTime: string,          // ISO timestamp
  options: {                  // Execution configuration
    enableLogging: boolean,
    retrievalOptions: {},
    outputConfig: {},
    rateLimits: {}
  },
  context: {                  // Runtime context
    token: {
      access_token: string,
      token_type: string,
      expires_in: number,
      obtained_at: string
    }
  },
  workflow: {                 // Workflow state
    currentStep: string,
    stepHistory: [],
    errors: []
  },
  data: {                     // Business data
    organizations: {},
    orgPatients: {},
    // ... other resources
  },
  pagination: {}              // Pagination tracking
}
```

**Utilities**:
- `createInitialState(options)` - Initialize state with options
- `updateContext(state, context)` - Update runtime context
- `updateWorkflow(state, step)` - Track workflow progression
- `addData(state, key, value)` - Add business data
- `setPagination(state, key, paginationInfo)` - Track pagination

### 2. Options Validator
**Location**: `lambda/layers/core-utilities/nodejs/core-utilities/options-validator.js`

**Validates**:
- Output configuration (type, targets, settings)
- Retrieval options (filters, pagination)
- Rate limiting configuration
- Logging preferences

**Output Target Types**:
- `sqs` - Amazon SQS queues
- `eventbridge` - Amazon EventBridge
- `dynamodb` - DynamoDB tables
- `cloudwatch` - CloudWatch Logs
- `lambda` - Lambda functions
- `multi` - Multiple targets simultaneously

### 3. Output Router Service
**Location**: `lambda/functions/shared-infrastructure/services/output-router-service.js`

**Capabilities**:
- Routes data to configured AWS services
- Supports batch operations for efficiency
- Handles errors per target
- Provides detailed routing results

**Output Target Configurations**:

#### SQS
```javascript
{
  type: "sqs",
  queueUrl: "https://sqs.region.amazonaws.com/account/queue-name"
}
```

#### EventBridge
```javascript
{
  type: "eventbridge",
  eventBusName: "custom-bus",  // optional, defaults to 'default'
  source: "tc.patient.sync",
  detailType: "Patient Data Update"
}
```

#### DynamoDB
```javascript
{
  type: "dynamodb",
  tableName: "patient-data-table",
  keyAttribute: "patientId"
}
```

#### CloudWatch Logs
```javascript
{
  type: "cloudwatch",
  logGroupName: "/aws/tc-admin/patient-data-sync",
  logStreamName: "execution-logs"
}
```

#### Lambda
```javascript
{
  type: "lambda",
  functionName: "data-processor",
  invocationType: "Event"  // or "RequestResponse"
}
```

#### Multi-Target
```javascript
{
  type: "multi",
  targets: [
    { type: "sqs", queueUrl: "..." },
    { type: "cloudwatch", logGroupName: "...", logStreamName: "..." }
  ]
}
```

### 4. Updated Lambda Handlers

#### Authorizer Handler
**Location**: `lambda/functions/shared-infrastructure/handlers/authorizer-handler.js`

**Changes**:
- Accepts canonical state or creates initial state
- Returns complete state with token context
- Tracks authorization timestamp

#### Resource Retriever Handler
**Location**: `lambda/functions/shared-infrastructure/handlers/resource-handler.js`

**Changes**:
- Accepts state for execution tracking
- Returns pagination metadata from FHIR responses
- Extracts `next` and `previous` links from bundle

#### Output Router Handler
**Location**: `lambda/functions/shared-infrastructure/handlers/output-router-handler.js`

**New Handler**:
- Routes data to configured output targets
- Validates output configuration
- Returns routing results with success/failure details

### 5. Updated State Machine
**Location**: `lib/constructs/polling-state-machine.js`

**Key Changes**:
1. **Initialize State Step** - Creates canonical state at start
2. **Authorizer** - Updates state with token context
3. **Resource Retrievers** - Pass state, receive pagination metadata
4. **Output Router** - Replaces hardcoded SQS step
5. **Flexible Logging** - Uses `enableLogging` option
6. **Timeout** - Added 1-hour execution timeout

**Flow**:
```
InitializeState
  → Authorize
  → RetrieveOrgs
  → [LogOrgs if enabled]
  → MapOrgsToPatients
      → RetrievePatients
      → [LogPatients if enabled]
      → MapPatientToObservations
          → RetrieveObservations
          → [LogObservations if enabled]
          → RoutePatientData (Output Router)
```

### 6. CDK Updates
**Location**: `lib/constructs/lambda-functions.js`

**Added**:
- `outputRouter` Lambda function with IAM permissions for:
  - SQS: `SendMessage`, `GetQueueUrl`
  - EventBridge: `PutEvents`
  - DynamoDB: `PutItem`, `BatchWriteItem`
  - CloudWatch: `CreateLogGroup`, `CreateLogStream`, `PutLogEvents`
  - Lambda: `InvokeFunction`

## Testing

### Sample Input
**File**: `docs/examples/state-machine-input-phase1.json`

```json
{
  "options": {
    "enableLogging": false,
    "retrievalOptions": {
      "_count": 1000
    },
    "outputConfig": {
      "type": "cloudwatch",
      "logGroupName": "/aws/tc-admin/patient-data-sync",
      "logStreamName": "test-execution"
    }
  }
}
```

### Deploy
```bash
npm run cdk deploy
```

### Execute State Machine
```bash
aws stepfunctions start-execution \
  --state-machine-arn "arn:aws:states:REGION:ACCOUNT:stateMachine:NAME" \
  --input file://docs/examples/state-machine-input-phase1.json
```

### View Results
```bash
aws logs get-log-events \
  --log-group-name /aws/tc-admin/patient-data-sync \
  --log-stream-name test-execution
```

## Architecture Benefits

### 1. Standardized State
- Consistent structure across all Lambda functions
- Easy to add new fields without breaking changes
- Clear separation of concerns (context, workflow, data, pagination)

### 2. Flexible Output
- No hardcoded output dependencies
- Can route to any AWS service
- Support for multiple simultaneous outputs
- Easy A/B testing with different targets

### 3. Execution Tracking
- Unique execution IDs (ULID-based)
- Workflow step history
- Error tracking
- Pagination state management

### 4. Testability
- CloudWatch output for safe testing
- No side effects on production queues/tables
- Complete execution visibility

## Next Steps

Phase 2 will implement:
- Pagination handling (Lambda detects, Step Functions controls)
- Rate limiting with token bucket algorithm
- Retry logic with exponential backoff
- Execution metrics and monitoring

## Dependencies

### AWS SDK Packages (aws-services layer)
- `@aws-sdk/client-sqs`
- `@aws-sdk/client-eventbridge`
- `@aws-sdk/client-dynamodb`
- `@aws-sdk/lib-dynamodb`
- `@aws-sdk/client-cloudwatch-logs`
- `@aws-sdk/client-lambda`

### Core Utilities (core-utilities layer)
- `ulid` - Unique identifier generation

All dependencies installed and validated.
