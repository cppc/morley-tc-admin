# ThoroughCare Patient Data Pipeline

**Extracted and refactored implementation of the ThoroughCare healthcare data processing pipeline.**

## Overview

This project provides a serverless healthcare data pipeline that:

- **Retrieves** patient data from healthcare APIs
- **Processes** patient records with ML-based risk assessments
- **Generates** clinical reports and documentation
- **Manages** audit logging and data compliance

## Architecture

- **AWS CDK** for infrastructure as code
- **Lambda Functions** for serverless processing
- **DynamoDB** for patient data storage
- **SQS Queues** for event-driven processing
- **Step Functions** for workflow orchestration
- **ML Classifier** for risk assessment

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

- **TC Admin** - Administrative API endpoints
- **Patient Processor** - Processes patient data records
- **Assessment Handler** - Performs ML-based risk assessments  
- **Report Generator** - Creates clinical reports
- **Resource Retriever** - Fetches data from external APIs
- **Resource Logger** - Logs API interactions

### Lambda Layers

- **TC Common** - Shared TC-specific utilities and constants
- **API Utils** - API Gateway and authentication helpers
- **Datastore** - Database access layer with repositories
- **PDF Generation** - PDF creation and processing
- **Healthcare Data** - Medical codes and healthcare-specific data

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

## Security

- All Lambda functions use least-privilege IAM roles
- DynamoDB tables have encryption at rest enabled
- API Gateway endpoints use Cognito authentication
- VPC configuration for network isolation where needed

## Monitoring

- CloudWatch logs for all Lambda functions
- CloudWatch metrics and alarms
- X-Ray tracing for performance monitoring
- Audit logging for compliance tracking

## Support

For issues and questions, please contact the development team or create an issue in the repository.

---

**Created:** October 2025  
**Status:** Active Development  
**Version:** 1.0.0