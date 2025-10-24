# Lambda Function Refactoring

## Overview

The Lambda function constructs have been refactored to provide cleaner abstractions, proper path resolution, and better separation of concerns.

## Architecture

### Base Constructs

#### `BaseLambdaFunction`
- Core Lambda function construct with consistent path and handler resolution
- Handles common configuration: runtime, timeout, memory, layers, environment variables
- Path resolution: `lambda/functions/{codeDir}/{handler}`

#### Specialized Constructs

1. **`StateMachineFunction`** - For Step Functions workflow tasks
   - Automatically includes patient data access policy
   - Pre-configured with `DYNAMO_TABLE_PREFIX` and `SECRET_ID` environment variables
   - Used by: authorizer, resourceRetriever, resourceLogger

2. **`QueueFunction`** - For SQS event-driven processing
   - Configurable timeout for batch processing
   - Pre-configured with `DYNAMO_TABLE_PREFIX`
   - Used by: patientProcessor, assessmentHandler

3. **`ApiFunction`** - For API Gateway integrations
   - Pre-configured with `SECRET_ID` for authentication
   - Used by: tcAdmin

4. **`ReportGenerationFunction`** - Specialized for PDF generation
   - Higher memory (2048 MB) and timeout (15 minutes)
   - Includes S3, Secrets Manager, and DynamoDB permissions
   - Pre-configured with report bucket and FHIR integration settings

### Function Directory Structure

```
lambda/functions/
├── shared-infrastructure/      # State machine functions
│   ├── handlers/
│   │   ├── authorizer-handler.js
│   │   └── resource-handler.js
│   └── package.json           # "type": "module"
│
├── patient-processing/        # Queue and API functions
│   ├── handlers/
│   │   ├── patient-sync-handler.js
│   │   └── assessment-handler.js
│   ├── services/
│   ├── utils/
│   ├── tc-admin.js
│   └── package.json           # "type": "module"
│
└── report-generation/         # Report generation
    ├── handlers/
    │   └── report-generation-handler.js
    ├── services/
    └── package.json           # "type": "module"
```

## Function Definitions

### State Machine Functions (Step Functions)

| Function | Code Dir | Handler |
|----------|----------|---------|
| authorizer | shared-infrastructure | handlers/authorizer-handler.handler |
| resourceRetriever | shared-infrastructure | handlers/resource-handler.resourceRetriever |
| resourceLogger | shared-infrastructure | handlers/resource-handler.resourceLogger |

### Queue Functions (SQS Triggered)

| Function | Code Dir | Handler |
|----------|----------|---------|
| patientProcessor | patient-processing | handlers/patient-sync-handler.handler |
| assessmentHandler | patient-processing | handlers/assessment-handler.handler |

### API Functions (API Gateway)

| Function | Code Dir | Handler |
|----------|----------|---------|
| tcAdmin | patient-processing | tc-admin.tcAdmin |

### Report Functions

| Function | Code Dir | Handler |
|----------|----------|---------|
| reportGenerator | report-generation | handlers/report-generation-handler.handler |

## Layer Assignment

### Standard Layers (Most Functions)
- core-utilities
- data-services
- database-layer
- aws-services
- healthcare-data

### PDF Layers (Report Generation)
- core-utilities
- data-services
- aws-services
- pdf-generation

## Key Improvements

1. **Clear Separation of Concerns**
   - Functions grouped by purpose (state machine, queue, API, reports)
   - Specialized constructs with appropriate defaults

2. **Consistent Path Resolution**
   - All paths resolved via `codeDir` parameter
   - Handler paths explicitly specified (no magic concatenation)

3. **No Parameter Confusion**
   - Removed ambiguous `name` and `handlerFile` parameters
   - Direct `codeDir` and `handler` specification

4. **Proper ES Module Support**
   - Each function directory has `package.json` with `"type": "module"`

5. **Layer Optimization**
   - Standard layers for most functions
   - Specialized PDF layers only for report generation

## Migration Notes

- Old directories (`patient-processor`, `report-generator`) can be removed after successful deployment
- All handler paths now explicitly defined in construct instantiation
- Functions accessed via `PatientDataFunctions.getFunction(id)`
