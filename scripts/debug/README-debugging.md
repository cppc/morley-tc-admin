# Queue Debugging Scripts

This directory contains debugging scripts to help test and monitor the SQS queues in the Morley Primo Admin system.

## Prerequisites

- AWS CLI configured with appropriate permissions
- `jq` command-line JSON processor
- Deployed CloudFormation stack with queue outputs

## Available Scripts

### 1. `test-assessment.sh` - Assessment Queue Testing

Tests the assessment request queue by sending a test patient message.

```bash
./scripts/test-assessment.sh <environment>
```

**Example:**
```bash
./scripts/test-assessment.sh dev
```

**What it does:**
- Retrieves the assessment queue URL from CloudFormation stack outputs
- Sends the test patient data from `scripts/test-pat.json`
- Shows message ID and queue status
- Provides monitoring guidance

### 2. `test-report.sh` - Report Generation Testing

Tests the PDF report generation queue.

```bash
./scripts/test-report.sh <environment>
```

**Example:**
```bash
./scripts/test-report.sh dev
```

**What it does:**
- Sends a test report generation request
- Uses sample lab results data
- Monitors queue status after message is sent
- Provides guidance for checking S3 bucket and CloudWatch logs

### 3. `monitor-queues.sh` - Comprehensive Queue Monitoring

Monitors all queues in the system and provides status information.

```bash
./scripts/monitor-queues.sh <environment>
```

**Example:**
```bash
./scripts/monitor-queues.sh dev
```

**What it shows:**
- All queue URLs from stack outputs
- Message counts (available, in-flight, delayed)
- Age of oldest message
- Alerts for high message counts or DLQ messages
- Quick action commands

## Queue Types Monitored

1. **Patient Updates Queue** - Patient data changes from Step Functions
2. **Assessment Request Queue** - Requests for patient risk assessments
3. **Report Generation Queue** - PDF report generation requests  
4. **Dead Letter Queue** - Failed messages from all queues

## Test Data Files

- `scripts/test-pat.json` - Sample patient data with vital signs and lab results
- Contains DynamoDB-formatted patient record with:
  - Patient demographics (Harriett Levin)
  - Blood pressure readings over time
  - BMI, weight, height measurements
  - Lab results (A1c, cholesterol, etc.)

## Monitoring CloudWatch Logs

After sending test messages, monitor the corresponding Lambda functions:

```bash
# List all log groups for the stack
aws logs describe-log-groups --log-group-name-prefix '/aws/lambda/morley-tc-dev'

# Tail a specific function's logs
aws logs tail /aws/lambda/morley-tc-dev-assessmentHandler --follow

# View recent logs for report generator
aws logs tail /aws/lambda/morley-tc-dev-reportGenerator --follow
```

## Troubleshooting

### Common Issues

1. **Queue URL not found**
   - Ensure the CloudFormation stack is deployed
   - Check that queue outputs have been added to the stack
   - Verify the environment parameter matches your deployed stack

2. **Permission denied**
   - Ensure AWS CLI has SQS permissions
   - Check IAM roles for the calling user/role

3. **Message processing failures**
   - Check CloudWatch logs for Lambda function errors
   - Monitor the Dead Letter Queue for failed messages
   - Verify Lambda function environment variables

### Useful AWS CLI Commands

```bash
# Purge a queue (removes all messages)
aws sqs purge-queue --queue-url <QUEUE_URL>

# Get detailed queue attributes
aws sqs get-queue-attributes --queue-url <QUEUE_URL> --attribute-names All

# Peek at messages without consuming them
aws sqs receive-message --queue-url <QUEUE_URL> --max-number-of-messages 1

# Get queue policy
aws sqs get-queue-attributes --queue-url <QUEUE_URL> --attribute-names Policy
```

## Infrastructure Changes

These scripts require the following infrastructure changes:

1. **PatientDataQueues construct** - Added `outputs()` method to export queue URLs
2. **TcStack** - Added queue outputs to stack outputs via `...this.queues.outputs()`

The queue outputs are exported with the pattern: `{StackName}-{QueueOutputKey}`

Example output keys:
- `morley-tc-dev-AssessmentRequestQueueUrl`
- `morley-tc-dev-ReportGenerationQueueUrl`
- `morley-tc-dev-PatientUpdateQueueUrl`
- `morley-tc-dev-PatientProcessingDLQUrl`