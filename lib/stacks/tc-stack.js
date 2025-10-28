import {Arn, CfnOutput, Duration, RemovalPolicy, Stack} from "aws-cdk-lib";
import {SqsEventSource} from "aws-cdk-lib/aws-lambda-event-sources";
import {PatientDataTables} from "../constructs/data-tables.js";
import {Rule, RuleTargetInput, Schedule} from "aws-cdk-lib/aws-events";
import {SfnStateMachine} from "aws-cdk-lib/aws-events-targets";
import {PatientDataQueues} from "../constructs/sqs-queues.js";
import {PatientDataLayers} from "../constructs/lambda-layers.js";
import {PatientDataFunctions} from "../constructs/lambda-functions.js";
import {PatientDataPollingStateMachine} from "../constructs/polling-state-machine.js";
import {ReportsBucket} from "../constructs/reports-bucket.js";
import {API_GATEWAY_AUTH_URL_NAME, API_GATEWAY_URL_NAME} from "../patterns/common.js";
import {Api} from "../patterns/api.js";
import {LambdaIntegration} from "aws-cdk-lib/aws-apigateway";
import {StringParameter} from "aws-cdk-lib/aws-ssm";
import {TcAuth} from "../constructs/tc-auth.js";
import {ConfigLoader} from "../config/config-loader.js";
import {Outputs} from "../patterns/outputs.js";
import {ClassifierInstance} from "../constructs/ml-classifier.js";

function makeArn(scope, service, resource, resourceName) {
  const stack = Stack.of(scope);
  return Arn.format({
    service,
    resource,
    resourceName,
  }, stack);
}

class TcStack extends Stack {
  constructor(scope, id, props = {}) {
    super(scope, id, props);

    const {projectName, projectEnv} = props;

    // Load environment-specific configuration
    const configLoader = new ConfigLoader(projectEnv);
    const config = configLoader.loadConfig();

    console.log(`✅ Loaded configuration for environment: ${projectEnv}`);

    const prefix = () => config.computed.prefix

    //-----------------------------------------------
    // Authentication - Cognito User Pool for TC Admin
    //-----------------------------------------------

    const tcAuth = new TcAuth(this, 'TcAuth', {
      prefix: prefix(),
      adminEmail: config.admin?.email || 'caserioc+cdk@gmail.com',
      passwordPolicy: config.auth.passwordPolicy,
      tokenValidity: {
        accessToken: configLoader.parseDuration(config.auth.tokenValidity.accessToken),
        refreshToken: configLoader.parseDuration(config.auth.tokenValidity.refreshToken),
        idToken: configLoader.parseDuration(config.auth.tokenValidity.idToken)
      },
      mfa: config.auth.mfa,
      accountRecovery: config.auth.accountRecovery,
      selfSignUpEnabled: config.auth.selfSignUpEnabled,
      removalPolicy: config.resources?.removalPolicy === 'RETAIN' ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY
    });
    this.tcAuth = tcAuth;

    const patientData = new PatientDataTables(
      this, 
      'PatienDatastore', 
      prefix(), 
      config.dynamodb?.encryptionAtRest || false
    );

    //-----------------------------------------------
    // SQS Queues for Event-Driven Processing
    //-----------------------------------------------

    const patientDataQueues = new PatientDataQueues(this, 'PatientDataQueues', {
      prefix: prefix()
    });

    //-----------------------------------------------
    // Lambda Layers
    //-----------------------------------------------

    const patientDataLayers = new PatientDataLayers(this, 'PatientDataLayers');

    //-----------------------------------------------
    // S3 Storage for Reports
    //-----------------------------------------------

    const reportsBucket = new ReportsBucket(this, 'ReportsBucket', {
      prefix: prefix()
    });

    // console.debug("Bucket:", reportsBucket);

    //-----------------------------------------------
    // ML Classifier EC2 Instance
    //-----------------------------------------------

    const classifierInstance = new ClassifierInstance(this, 'ClassifierInstance', {
      prefix: prefix(),
      amiId: 'ami-078fe62714bf5c3b1', // Fixed classifier AMI with XGBoost 1.3.3 and app.py fixes
      keyName: 'morleymed-dev-us-east-1' // Your existing key pair
    });
    this.classifierInstance = classifierInstance;

    // Secret name definition - actual secret will be created by TC API when needed
    const secretName = config.computed.secretName;

    const systemPollingFrequencyParameter = new StringParameter(this, 'SystemPollingFrequencyParameter', {
      parameterName: config.computed.parameterPaths.pollingFrequency,
      stringValue: config.polling.defaultFrequency
    });

    const systemPollingEnabledParameter = new StringParameter(this, 'SystemPollingEnabledParameter', {
      parameterName: config.computed.parameterPaths.pollingEnabled,
      stringValue: config.polling.defaultEnabled.toString()
    });

    //-----------------------------------------------
    // Functions
    //-----------------------------------------------

    const patientDataFunctions = new PatientDataFunctions(this, 'PatientDataFunctions',
      patientDataLayers, patientData, patientDataQueues, prefix(), reportsBucket, secretName, config, classifierInstance);

    // Add SQS event source to patient processor
    patientDataFunctions.getFunction('patientProcessor').function.addEventSource(
      new SqsEventSource(patientDataQueues.getQueue('update'), {
        batchSize: config.polling.batchSizes.patient,
        maxBatchingWindow: configLoader.parseDuration(config.polling.timeouts.batchWindow),
        reportBatchItemFailures: true // Enable partial batch failure reporting
      })
    );
    // Secret access will be handled via IAM policies in PatientDataFunctions

    // Add SQS event source to assessment processor
    patientDataFunctions.getFunction('assessmentHandler').function.addEventSource(
      new SqsEventSource(patientDataQueues.getQueue('assessment-request'), {
        batchSize: config.polling.batchSizes.assessment,
        maxBatchingWindow: configLoader.parseDuration(config.polling.timeouts.batchWindow),
        reportBatchItemFailures: true // Enable partial batch failure reporting
      })
    );
    patientDataQueues.getQueue('report-generation').grantSendMessages(patientDataFunctions.getFunction('assessmentHandler').function)

    // Add SQS event source to report generator
    const reportGeneratorFunction = patientDataFunctions.getFunction('reportGenerator');
    if (reportGeneratorFunction) {
      reportGeneratorFunction.function.addEventSource(
        new SqsEventSource(patientDataQueues.getQueue('report-generation'), {
          batchSize: config.polling.batchSizes.report,
          maxBatchingWindow: configLoader.parseDuration(config.polling.timeouts.reportBatchWindow),
          reportBatchItemFailures: true
        })
      );
      // Secret access will be handled via IAM policies in PatientDataFunctions
    }

    //-----------------------------------------------
    // Create Step Functions tasks
    //-----------------------------------------------

    const patientDataPollingStateMachine = new PatientDataPollingStateMachine(this, 'PatientDataPollingStateMachine', {
      functions: patientDataFunctions,
      queues: patientDataQueues,
    });

    this.data = patientData;
    this.queues = patientDataQueues;
    this.layers = patientDataLayers;
    this.functions = patientDataFunctions;
    this.stateMachine = patientDataPollingStateMachine;
    this.reportsBucket = reportsBucket;

    new Rule(this, 'SchedulePatientDataLoad', {
      ruleName: `${this.stackName}-PatientDataScheduleRule`,
      enabled: config.stepFunctions.schedule.enabled,
      description: "Schedule polling for patient data",
      schedule: Schedule.rate(configLoader.parseDuration(config.stepFunctions.schedule.rate)),
      targets: [new SfnStateMachine(patientDataPollingStateMachine.stateMachine, {
        input: RuleTargetInput.fromObject({
          options: { log: false }
        })
      })]
    });

    //-----------------------------------------------
    // API Gateway for TC Admin Interface
    //-----------------------------------------------

    // TC Admin API with Cognito authentication
    const tcAdminApi = new Api(this, 'TcAdminApi', {
      apiName: `${this.stackName}-TcAdminApi`,
      auth: tcAuth.authorizer,
      enableLogging: config.api.enableLogging
    });
    this.tcAdminApi = tcAdminApi;

    // Get the TC admin function and set the state machine ARN
    const tcAdminFunction = patientDataFunctions.getFunction('tcAdmin');

    tcAdminFunction.function.addEnvironment('STATE_MACHINE_ARN', patientDataPollingStateMachine.stateMachine.stateMachineArn);
    const tcAdminIntegration = new LambdaIntegration(tcAdminFunction.function);
    // Protected API routes - require authentication
    const apiResource = tcAdminApi.endpoint.root.addResource('api');

    // Add all the required admin endpoints with authentication
    // CORS OPTIONS methods are handled automatically by the Api construct
    const credentialsResource = apiResource.addResource('credentials');
    credentialsResource.addMethod('GET', tcAdminIntegration);
    credentialsResource.addMethod('POST', tcAdminIntegration);

    const pollingConfigResource = apiResource.addResource('polling-config');
    pollingConfigResource.addMethod('GET', tcAdminIntegration);
    pollingConfigResource.addMethod('POST', tcAdminIntegration);

    const auditLogResource = apiResource.addResource('audit-log');
    auditLogResource.addMethod('GET', tcAdminIntegration);

    const executionLogsResource = apiResource.addResource('execution-logs');
    executionLogsResource.addMethod('GET', tcAdminIntegration);

    const statusResource = apiResource.addResource('status');
    statusResource.addMethod('GET', tcAdminIntegration);

    const pollResource = apiResource.addResource('poll');
    pollResource.addMethod('POST', tcAdminIntegration);

    this.outputs();
  }

  outputs() {
    new Outputs(this, 'StackParameters', [
      ['StateMachineOutput', this.stateMachine.stateMachine.stateMachineArn],
      ['TcAdminApiUrl', this.tcAdminApi.endpoint.url],
      ...this.tcAuth.outputs(),
      ...this.data.outputs(),
      ...this.queues.outputs(),
    ])
  }
}

export {TcStack};
