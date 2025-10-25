# ThoroughCare Patient Data Pipeline

**Production-ready serverless healthcare data processing pipeline with intelligent state management and flexible output routing.**

## Overview

This project provides a scalable, serverless healthcare data pipeline that:

- **Retrieves** patient data from FHIR-compliant healthcare APIs with rate limiting
- **Processes** patient records with ML-based risk assessments
- **Routes** data flexibly to multiple output targets (SQS, EventBridge, DynamoDB, CloudWatch, Lambda)
- **Manages** state size intelligently to handle unlimited data volumes
- **Generates** clinical reports and documentation
- **Maintains** audit logging and data compliance

## Recent Enhancements (Phase 1 & 2)

### Phase 1: Canonical State & Output Routing ✅
- Standardized state structure across all Lambda functions
- Flexible output router supporting multiple AWS services
- Options validation with comprehensive schemas
- Execution tracking with ULID-based identifiers

### Phase 2: State Management & Rate Limiting ✅
- **State size monitoring** with progressive trimming (prevents 256KB limit errors)
- **Token bucket rate limiting** to respect API constraints
- **Smart state trimming** - data routed before removal from state
- Successfully tested: 79 patients across 5 organizations without state size errors

See `docs/phase1-implementation.md` and `docs/phase2-implementation.md` for detailed documentation.

## Architecture

### Core Services
- **AWS CDK** for infrastructure as code
- **Lambda Functions** for serverless processing with ES6 modules
- **DynamoDB** for patient data storage with GSI indexes
- **SQS Queues** for event-driven processing
- **Step Functions** for workflow orchestration with intelligent state management
- **ML Classifier** (EC2) for sepsis risk assessment

### Key Features
- **State Size Management**: Progressive trimming keeps state under 256KB limit
- **Rate Limiting**: Token bucket algorithm with per-second/per-minute enforcement
- **Output Routing**: Configurable data routing to SQS, EventBridge, DynamoDB, CloudWatch, or Lambda
- **Modular Design**: Clean separation of concerns with reusable services
- **Production Ready**: Comprehensive error handling, monitoring, and logging

## Project Structure

```
morley-tc-admin/
├── bin/app.js                    # CDK app entry point
├── lib/
│   ├── stacks/tc-stack.js       # Main TC stack definition
│   ├── constructs/              # Reusable CDK constructs
│   └── patterns/                # Common infrastructure patterns
├── lambda/
│   ├── functions/               # Lambda function implementations
│   └── layers/                  # Shared lambda layers
├── config/                      # Environment configurations
└── scripts/                     # Deployment and utility scripts
```

## Getting Started

### Prerequisites

- Node.js 18+ 
- AWS CLI configured
- CDK 2.x installed globally

### Setup

```bash
# Install dependencies
npm install

# Configure AWS profile (if needed)
aws configure --profile morleymed

# Deploy to development environment
npm run deploy -- --context env_name=dev

# Deploy to other environments
npm run deploy -- --context env_name=test
npm run deploy -- --context env_name=prod
```

### Environment Configuration

Environment-specific configuration is managed in `config/environments/`:

- `dev.json` - Development environment settings
- `test.json` - Test environment settings  
- `prod.json` - Production environment settings

### Available Commands

```bash
npm run build      # Build the project (no-op for JavaScript)
npm run deploy     # Deploy stack to AWS
npm run diff       # Show deployment differences
npm run synth      # Synthesize CloudFormation templates
npm run test       # Run unit tests
npm run lint       # Run code linting
```

## Components

### Lambda Functions

#### State Machine Functions
- **Authorizer** - OAuth token management for FHIR APIs
- **Resource Retriever** - Fetches FHIR resources with pagination and rate limiting
- **Resource Logger** - Logs FHIR resource access to DynamoDB
- **Output Router** - Routes data to configured output targets

#### Queue Processing Functions  
- **Patient Processor** - Processes patient data records from SQS
- **Assessment Handler** - Performs ML-based sepsis risk assessments

#### API Functions
- **TC Admin** - Administrative API endpoints for configuration

#### Report Generation
- **Report Generator** - Creates clinical PDF reports with FHIR integration

### Lambda Layers

- **Core Utilities** - State management, rate limiting, size monitoring, date/time helpers
- **Data Services** - FHIR services (auth, resource retrieval), output routing
- **Database Layer** - DynamoDB repositories with FHIR resource models  
- **AWS Services** - AWS SDK clients and utilities (SQS, EventBridge, DynamoDB, etc.)
- **Healthcare Data** - ICD-10, CPT, LOINC medical codes and reference data
- **PDF Generation** - PDF creation with Puppeteer and form-data handling

### Infrastructure

- **DynamoDB Tables** - Patient records, audit logs, resources
- **SQS Queues** - Patient updates, assessments, reports
- **Step Functions** - Data retrieval and processing workflows
- **Cognito** - User authentication and authorization
- **EC2 Instance** - ML classifier service

## Development

### Adding New Functions

1. Create function directory in `lambda/functions/`
2. Implement handler following standard pattern
3. Add function configuration to constructs
4. Update layer dependencies as needed

### Testing

```bash
# Run all tests
npm test

# Run tests in watch mode  
npm run test:watch

# Test specific function
npm test -- --testNamePattern="patient-processor"
```

### Deployment

The project supports multiple deployment environments with environment-specific configurations.

**Development:**
```bash
cdk deploy --context env_name=dev
```

**Production:**
```bash
cdk deploy --context env_name=prod
```

## Configuration Options

### State Machine Input

The polling state machine accepts comprehensive configuration:

```json
{
  "options": {
    "enableLogging": false,
    "retrievalOptions": {
      "_count": 100,
      "maxPages": 3
    },
    "rateLimits": {
      "enabled": true,
      "requestsPerSecond": 5,
      "requestsPerMinute": 100,
      "burstSize": 10
    },
    "outputConfig": {
      "type": "cloudwatch",
      "logGroupName": "/aws/tc-admin/patient-data-sync",
      "logStreamName": "execution-logs"
    }
  }
}
```

### Output Target Types

- **SQS**: `{type: "sqs", queueUrl: "..."}`
- **EventBridge**: `{type: "eventbridge", eventBusName: "...", source: "...", detailType: "..."}`
- **DynamoDB**: `{type: "dynamodb", tableName: "...", keyAttribute: "..."}`
- **CloudWatch**: `{type: "cloudwatch", logGroupName: "...", logStreamName: "..."}`
- **Lambda**: `{type: "lambda", functionName: "...", invocationType: "Event|RequestResponse"}`
- **Multi**: `{type: "multi", targets: [...]}`

## Security

- All Lambda functions use least-privilege IAM roles
- DynamoDB tables have encryption at rest enabled
- API Gateway endpoints use Cognito authentication
- OAuth 2.0 token management for FHIR API access
- Secrets Manager for credential storage
- VPC configuration for network isolation where needed

## Monitoring & Observability

### CloudWatch Logs
- All Lambda functions with structured logging
- State size monitoring with emoji indicators (🟢/🟡/🔴)
- Rate limiter status and token availability
- Execution tracking with unique IDs (ULID)

### Metrics
- State machine execution duration and status
- Lambda invocation counts and errors
- API request counts and latency
- Rate limit hits and wait times

### Tracing
- X-Ray tracing for performance monitoring
- Distributed tracing across service calls
- Step Functions execution visualization

### Audit Logging
- Complete audit trail in DynamoDB
- FHIR resource access logging
- Patient data processing events

## Support

For issues and questions, please contact the development team or create an issue in the repository.

## Performance

- **State Size**: Maintains < 1% of 256KB limit with smart trimming
- **Throughput**: Handles 79+ patients per execution
- **Rate Limiting**: Configurable 5-100 req/sec with burst support
- **Execution Time**: ~7 seconds for full organization scan

## Documentation

- `docs/phase1-implementation.md` - Canonical state and output routing
- `docs/phase2-implementation.md` - State management and rate limiting  
- `docs/examples/` - Sample state machine inputs for testing

## Troubleshooting

### State Size Errors
If you encounter "States.DataLimitExceeded" errors:
1. Check state size logs (🟢/🟡/🔴 indicators)
2. Reduce `_count` in retrievalOptions
3. Set lower `maxPages` limit
4. Verify trimming steps are functioning

### Rate Limiting
If API throttling occurs:
1. Enable rate limiting in options
2. Adjust `requestsPerSecond` and `requestsPerMinute`
3. Check rate limiter status in logs

---

**Created:** October 2025  
**Status:** Production Ready  
**Version:** 2.0.0 (Phase 1 & 2 Complete)  
**Last Updated:** October 25, 2025
