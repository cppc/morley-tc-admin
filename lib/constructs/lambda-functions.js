import {Construct} from "constructs";
import {Code, Runtime, Function} from "aws-cdk-lib/aws-lambda";
import {Effect, PolicyStatement} from "aws-cdk-lib/aws-iam";
import {makeArn} from "../patterns/lambda.js";
import {Duration} from "aws-cdk-lib";
import * as path from "path";

/**
 * Base Lambda Function construct with consistent path and handler resolution
 */
class BaseLambdaFunction extends Construct {
  constructor(scope, id, {
    codeDir,        // Directory containing the Lambda code (e.g., 'patient-processing')
    handler,        // Handler path (e.g., 'handlers/patient-sync-handler.handler')
    layers = [],    // Array of layer versions
    env = {},       // Environment variables
    timeout = Duration.seconds(30),
    memorySize = 1024,
    initialPolicy,
    additionalPolicies = []
  }) {
    super(scope, id);

    const codePath = path.join(process.cwd(), 'lambda', 'functions', codeDir);

    this.function = new Function(this, 'Function', {
      runtime: Runtime.NODEJS_LATEST,
      handler,
      code: Code.fromAsset(codePath),
      layers,
      timeout,
      memorySize,
      environment: {
        TZ: 'America/New_York',
        ...env,
      },
      ...(initialPolicy ? {initialPolicy} : {}),
    });

    // Apply additional policies
    additionalPolicies.forEach(policy => this.function.addToRolePolicy(policy));
  }
}

/**
 * State Machine Function - Lambdas used in Step Functions workflows
 */
class StateMachineFunction extends BaseLambdaFunction {
  constructor(scope, id, {
    codeDir,
    handler,
    layers,
    patientData,
    prefix,
    secretName,
    env = {},
    additionalPolicies = []
  }) {
    super(scope, id, {
      codeDir,
      handler,
      layers,
      env: {
        DYNAMO_TABLE_PREFIX: prefix,
        SECRET_ID: secretName,
        ...env,
      },
      additionalPolicies: [
        ...additionalPolicies,
        // Grant access to patient data tables
        patientData.accessPolicy()
      ]
    });

    this.patientData = patientData;
  }
}

/**
 * Queue Processing Function - Lambdas triggered by SQS events
 */
class QueueFunction extends BaseLambdaFunction {
  constructor(scope, id, {
    codeDir,
    handler,
    layers,
    patientData,
    prefix,
    env = {},
    timeout = Duration.seconds(30),
    additionalPolicies = []
  }) {
    super(scope, id, {
      codeDir,
      handler,
      layers,
      timeout,
      env: {
        DYNAMO_TABLE_PREFIX: prefix,
        ...env,
      },
      additionalPolicies
    });

    this.patientData = patientData;
  }
}

/**
 * API Function - Lambdas for API Gateway integrations
 */
class ApiFunction extends BaseLambdaFunction {
  constructor(scope, id, {
    codeDir,
    handler,
    layers,
    secretName,
    env = {},
    additionalPolicies = []
  }) {
    super(scope, id, {
      codeDir,
      handler,
      layers,
      env: {
        SECRET_ID: secretName,
        ...env,
      },
      additionalPolicies
    });
  }
}

/**
 * Report Generation Function - Specialized for PDF generation
 */
class ReportGenerationFunction extends BaseLambdaFunction {
  constructor(scope, id, {
    layers,
    patientData,
    prefix,
    secretName,
    reportsBucket,
    config,
    env = {}
  }) {
    super(scope, id, {
      codeDir: 'report-generation',
      handler: 'handlers/report-generation-handler.handler',
      layers,
      timeout: Duration.minutes(15),
      memorySize: 2048,
      env: {
        DYNAMO_TABLE_PREFIX: prefix,
        SECRET_ID: secretName,
        AUDIT_LOG_TABLE_NAME: patientData.getTable('audit-log').tableName,
        DOCUMENT_REFERENCE_TABLE_NAME: patientData.getTable('document-references').tableName,
        REPORTS_BUCKET_NAME: reportsBucket.bucket.bucketName,
        ENABLE_FHIR_INTEGRATION: config?.reportGenerator?.enableFhirIntegration?.toString() || 'true',
        FIGMA_REPORT_FILE_KEY: process.env.FIGMA_REPORT_FILE_KEY || 'default-report-template',
        PDF_OUTPUT_MODE: config?.reportGenerator?.pdfOutputMode || 'BASE64',
        ALWAYS_STORE_S3: config?.reportGenerator?.alwaysStoreS3?.toString() || 'false',
        MAX_BASE64_SIZE: config?.reportGenerator?.maxBase64Size?.toString() || '5242880',
        ...env,
      },
      additionalPolicies: [
        // S3 permissions for report storage
        new PolicyStatement({
          effect: Effect.ALLOW,
          actions: ["s3:PutObject", "s3:PutObjectAcl", "s3:GetObject", "s3:DeleteObject"],
          resources: [`${reportsBucket.bucket.bucketArn}/*`]
        }),
        new PolicyStatement({
          effect: Effect.ALLOW,
          actions: ["s3:GetBucketLocation", "s3:ListBucket"],
          resources: [reportsBucket.bucket.bucketArn]
        }),
        new PolicyStatement({
          actions: ['secretsmanager:GetSecretValue'],
          resources: [`arn:aws:secretsmanager:*:*:secret:${secretName}-*`]
        }),
        // DynamoDB permissions for DocumentReference table
        new PolicyStatement({
          effect: Effect.ALLOW,
          actions: ["dynamodb:PutItem", "dynamodb:GetItem", "dynamodb:UpdateItem", "dynamodb:Query"],
          resources: [
            patientData.getTable('document-references').table.tableArn,
            `${patientData.getTable('document-references').table.tableArn}/index/*`
          ]
        })
      ]
    });

    // Grant additional access
    patientData.getTable('audit-log').table.grantReadWriteData(this.function);
    reportsBucket.grantAccess(this.function);
  }
}

/**
 * Central construct for managing all Lambda functions in the TC stack
 */
export class PatientDataFunctions extends Construct {
  functions = {};

  getFunction = id => this.functions[id];

  constructor(scope, id, layers, patientData, queues, prefix, reportsBucket, secretName, config = null, classifierInstance = null) {
    super(scope, id);

    // Standard layer configuration
    const standardLayers = [
      layers.getLayerVersion("core-utilities"),
      layers.getLayerVersion("data-services"),
      layers.getLayerVersion("database-layer"),
      layers.getLayerVersion("aws-services"),
      layers.getLayerVersion("healthcare-data"),
    ];

    const pdfLayers = [
      layers.getLayerVersion("core-utilities"),
      layers.getLayerVersion("data-services"),
      layers.getLayerVersion("aws-services"),
      layers.getLayerVersion("pdf-generation"),
    ];

    //-----------------------------------------------
    // State Machine Functions (used in Step Functions)
    //-----------------------------------------------

    // Authorizer - validates FHIR API credentials
    this.functions.authorizer = new StateMachineFunction(this, 'Authorizer', {
      codeDir: 'shared-infrastructure',
      handler: 'handlers/authorizer-handler.handler',
      layers: standardLayers,
      patientData,
      prefix,
      secretName,
      additionalPolicies: [
        new PolicyStatement({
          actions: [
            'secretsmanager:GetSecretValue',
            'secretsmanager:PutSecretValue',
            'secretsmanager:CreateSecret',
            'secretsmanager:UpdateSecret',
            'secretsmanager:DescribeSecret'
          ],
          resources: [`arn:aws:secretsmanager:*:*:secret:${secretName}-*`]
        })
      ]
    });

    // Resource Retriever - fetches FHIR resources
    this.functions.resourceRetriever = new StateMachineFunction(this, 'ResourceRetriever', {
      codeDir: 'shared-infrastructure',
      handler: 'handlers/resource-handler.resourceRetriever',
      layers: standardLayers,
      patientData,
      prefix,
      secretName,
      additionalPolicies: [
        new PolicyStatement({
          actions: [
            'secretsmanager:GetSecretValue',
            'secretsmanager:PutSecretValue',
            'secretsmanager:CreateSecret',
            'secretsmanager:UpdateSecret',
            'secretsmanager:DescribeSecret'
          ],
          resources: [`arn:aws:secretsmanager:*:*:secret:${secretName}-*`]
        })
      ]
    });

    // Resource Logger - logs FHIR resource access
    this.functions.resourceLogger = new StateMachineFunction(this, 'ResourceLogger', {
      codeDir: 'shared-infrastructure',
      handler: 'handlers/resource-handler.resourceLogger',
      layers: standardLayers,
      patientData,
      prefix,
      secretName,
      env: {
        RESOURCE_TABLE_NAME: patientData.getTable('resources').tableName,
      }
    });

    // Output Router - routes data to configured output targets
    this.functions.outputRouter = new StateMachineFunction(this, 'OutputRouter', {
      codeDir: 'shared-infrastructure',
      handler: 'handlers/output-router-handler.handler',
      layers: standardLayers,
      patientData,
      prefix,
      secretName,
      additionalPolicies: [
        // SQS permissions
        new PolicyStatement({
          effect: Effect.ALLOW,
          actions: ['sqs:SendMessage', 'sqs:GetQueueUrl'],
          resources: ['*'] // Will be scoped by queue configuration
        }),
        // EventBridge permissions
        new PolicyStatement({
          effect: Effect.ALLOW,
          actions: ['events:PutEvents'],
          resources: ['*']
        }),
        // DynamoDB permissions (for data output)
        new PolicyStatement({
          effect: Effect.ALLOW,
          actions: ['dynamodb:PutItem', 'dynamodb:BatchWriteItem'],
          resources: ['*'] // Will be scoped by table configuration
        }),
        // CloudWatch Logs permissions
        new PolicyStatement({
          effect: Effect.ALLOW,
          actions: ['logs:CreateLogGroup', 'logs:CreateLogStream', 'logs:PutLogEvents'],
          resources: ['*']
        }),
        // Lambda invoke permissions (for lambda output target)
        new PolicyStatement({
          effect: Effect.ALLOW,
          actions: ['lambda:InvokeFunction'],
          resources: ['*'] // Will be scoped by function configuration
        })
      ]
    });
    
    // Execution Logger - logs state machine execution lifecycle
    this.functions.executionLogger = new StateMachineFunction(this, 'ExecutionLogger', {
      codeDir: 'shared-infrastructure',
      handler: 'handlers/execution-log-handler.logStart',
      layers: standardLayers,
      patientData,
      prefix,
      secretName,
      env: {
        EXECUTION_LOG_TABLE: patientData.getTable('execution-log').tableName,
      },
      additionalPolicies: [
        new PolicyStatement({
          effect: Effect.ALLOW,
          actions: [
            'dynamodb:PutItem',
            'dynamodb:UpdateItem',
            'dynamodb:Query',
            'dynamodb:GetItem'
          ],
          resources: [
            patientData.getTable('execution-log').table.tableArn,
            `${patientData.getTable('execution-log').table.tableArn}/index/*`
          ]
        }),
        // Step Functions permissions for replay
        new PolicyStatement({
          effect: Effect.ALLOW,
          actions: ['states:StartExecution'],
          resources: ['*'] // Will be scoped to specific state machine
        })
      ]
    });

    //-----------------------------------------------
    // Queue Processing Functions (triggered by SQS)
    //-----------------------------------------------

    const assessRequestQueue = queues.getQueue('assessment-request');
    const reportRequestQueue = queues.getQueue('report-generation');

    // Patient Processor - processes patient updates from queue
    this.functions.patientProcessor = new QueueFunction(this, 'PatientProcessor', {
      codeDir: 'patient-processing',
      handler: 'handlers/patient-sync-handler.handler',
      layers: standardLayers,
      patientData,
      prefix,
      env: {
        RESOURCE_TABLE_NAME: patientData.getTable('resources').tableName,
        ASSESSMENT_QUEUE_URL: assessRequestQueue.queueUrl,
      }
    });
    assessRequestQueue.grantSendMessages(this.functions.patientProcessor.function);

    // Assessment Handler - runs ML assessments on patients
    this.functions.assessmentHandler = new QueueFunction(this, 'AssessmentHandler', {
      codeDir: 'patient-processing',
      handler: 'handlers/assessment-handler.handler',
      layers: standardLayers,
      patientData,
      prefix,
      env: {
        SEPSIS_AI_URL: classifierInstance 
          ? `http://${classifierInstance.publicIpAddress}:5000/sepsis` 
          : 'http://ec2-54-91-172-140.compute-1.amazonaws.com:5000/sepsis',
        SEPSIS_API_KEY: 'eKp8YWyzzw7kq0mlHAkmD4ZT5iGCkvPYUp4n4mR8',
        REPORT_REQUEST_QUEUE_URL: reportRequestQueue.queueUrl,
      }
    });
    reportRequestQueue.grantSendMessages(this.functions.assessmentHandler.function);

    // Allow classifier instance to receive traffic from assessment handler
    if (classifierInstance) {
      classifierInstance.allowAccessFrom(this.functions.assessmentHandler.function);
    }

    //-----------------------------------------------
    // API Functions
    //-----------------------------------------------

    // TC Admin - API for managing system configuration
    this.functions.tcAdmin = new ApiFunction(this, 'TcAdmin', {
      codeDir: 'tc-admin',
      handler: 'tc-admin.tcAdmin',
      layers: standardLayers,
      secretName,
      env: {
        AUDIT_LOG_TABLE_NAME: patientData.getTable('audit-log').tableName,
        EXECUTION_LOG_TABLE_NAME: patientData.getTable('execution-log').tableName,
        DYNAMO_TABLE_PREFIX: prefix,
        PARAMETER_PREFIX: `${prefix}/tc-admin`,
        EVENTBRIDGE_RULE_NAME: `${prefix}-PatientDataScheduleRule`,
        STATE_MACHINE_ARN: '', // Set by TcStack after state machine creation
      },
      additionalPolicies: [
        // Secrets Manager access
        new PolicyStatement({
          effect: Effect.ALLOW,
          actions: [
            'secretsmanager:GetSecretValue',
            'secretsmanager:PutSecretValue',
            'secretsmanager:CreateSecret',
            'secretsmanager:UpdateSecret',
            'secretsmanager:DescribeSecret'
          ],
          resources: [`arn:aws:secretsmanager:*:*:secret:${secretName}-*`]
        }),
        // Parameter Store access
        new PolicyStatement({
          effect: Effect.ALLOW,
          actions: [
            'ssm:GetParameter',
            'ssm:GetParameters',
            'ssm:PutParameter',
            'ssm:DeleteParameter',
            'ssm:GetParametersByPath'
          ],
          resources: [`${makeArn(scope, 'ssm', 'parameter', `${prefix}/tc-admin/*`)}`]
        }),
        // EventBridge access
        new PolicyStatement({
          effect: Effect.ALLOW,
          actions: [
            'events:PutRule',
            'events:DeleteRule',
            'events:DescribeRule',
            'events:EnableRule',
            'events:DisableRule',
            'events:ListTargetsByRule'
          ],
          resources: [`${makeArn(scope, 'events', 'rule', `${prefix}-PatientDataScheduleRule`)}`]
        }),
        // DynamoDB permissions for audit log
        new PolicyStatement({
          effect: Effect.ALLOW,
          actions: [
            "dynamodb:DeleteItem",
            "dynamodb:GetItem",
            "dynamodb:PutItem",
            "dynamodb:Scan",
            "dynamodb:Query",
            "dynamodb:UpdateItem"
          ],
          resources: [
            patientData.getTable('audit-log').table.tableArn,
            `${patientData.getTable('audit-log').table.tableArn}/index/*`
          ]
        }),
        // DynamoDB permissions for execution log (read-only)
        new PolicyStatement({
          effect: Effect.ALLOW,
          actions: [
            "dynamodb:GetItem",
            "dynamodb:Scan",
            "dynamodb:Query"
          ],
          resources: [
            patientData.getTable('execution-log').table.tableArn,
            `${patientData.getTable('execution-log').table.tableArn}/index/*`
          ]
        }),
        // Step Functions access
        new PolicyStatement({
          effect: Effect.ALLOW,
          actions: ['states:StartExecution', 'states:DescribeExecution', 'states:ListExecutions'],
          resources: [
            'arn:aws:states:*:*:stateMachine:PatientDataPollingStateMachine*',
            'arn:aws:states:*:*:execution:PatientDataPollingStateMachine*'
          ]
        }),
        // Grant patient data access
        patientData.accessPolicy()
      ]
    });

    //-----------------------------------------------
    // Report Generation Function
    //-----------------------------------------------

    if (reportsBucket) {
      this.functions.reportGenerator = new ReportGenerationFunction(this, 'ReportGenerator', {
        layers: pdfLayers,
        patientData,
        prefix,
        secretName,
        reportsBucket,
        config,
        env: {
          REPORT_GENERATION_QUEUE_URL: queues.getQueue('report-generation').queueUrl,
        }
      });
    }
  }
}
