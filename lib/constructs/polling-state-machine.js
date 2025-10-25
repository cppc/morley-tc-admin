import {Construct} from "constructs";
import {LambdaInvoke} from "aws-cdk-lib/aws-stepfunctions-tasks";
import {
  Choice,
  Condition,
  DefinitionBody,
  JsonPath,
  Pass,
  StateMachine,
  TaskInput,
  Map,
  Timeout,
} from "aws-cdk-lib/aws-stepfunctions";
import {Duration} from "aws-cdk-lib";

export class PatientDataPollingStateMachine extends Construct {
  constructor(scope, id, props = {}) {
    super(scope, id);

    const {
      functions,
      queues
    } = props;

    // Initialize execution state
    const initializeState = new Pass(this, 'InitializeState', {
      parameters: {
        "context": {
          "executionId.$": "$$.Execution.Name",
          "startTime.$": "$$.State.EnteredTime",
          "options.$": "$.options"
        },
        "workflow": {
          "currentStep": "Initialize",
          "stepData": {},
          "pagination": {
            "currentResource": null,
            "currentPage": 1,
            "totalRetrieved": 0,
            "nextUrl": null,
            "hasMore": false
          },
          "statistics": {
            "requests": 0,
            "organizations": 0,
            "patients": 0,
            "observations": 0,
            "startTime.$": "$$.State.EnteredTime"
          }
        },
        "data": {
          "token": null,
          "organizations": [],
          "patients": [],
          "observations": []
        }
      },
      resultPath: "$"
    });

    // Authorize and get token
    const authorizerStep = new LambdaInvoke(this, 'Authorize', {
      lambdaFunction: functions.getFunction('authorizer').function,
      outputPath: '$.Payload',
      resultPath: "$"
    });

    // Retrieve Organizations
    const retrieveOrgsStep = new LambdaInvoke(this, 'RetrieveOrgs', {
      lambdaFunction: functions.getFunction('resourceRetriever').function,
      payload: TaskInput.fromObject({
        "resourceType": "Organization",
        "token.$": "$.data.token.access_token",
        "options.$": "$.context.options.retrievalOptions",
        "state.$": "$"
      }),
      resultSelector: {
        "items.$": "$.Payload.items",
        "pagination.$": "$.Payload.pagination",
        "totalCount.$": "$.Payload.totalCount"
      },
      resultPath: '$.data.organizations',
    });

    // Optional: Log Organizations
    const logOrgsStep = new LambdaInvoke(this, 'LogOrgs', {
      lambdaFunction: functions.getFunction('resourceLogger').function,
      payload: TaskInput.fromObject({
        "resources.$": "$.data.organizations.items",
      }),
      resultPath: '$.workflow.logResult',
    })

    const handleLogOrgs = new Choice(this, 'LogOrgsIfSet', {})
      .when(Condition.booleanEquals('$.context.options.enableLogging', true), logOrgsStep)
      .otherwise(new Pass(this, 'SkipLogOrgs', {}));

    // Simplify organizations to just essential fields
    const simplifyOrgsStep = new Pass(this, 'SimplifyOrgs', {
      parameters: {
        "context.$": "$.context",
        "workflow.$": "$.workflow",
        "data": {
          "token.$": "$.data.token",
          "organizations": {
            "items.$": "$.data.organizations.items",
            "totalCount.$": "$.data.organizations.totalCount"
          }
        }
      },
      comment: "Keep only essential organization data before processing"
    });

    // Map over Organizations to retrieve Patients
    const orgToPatientsMap = new Map(this, 'MapOrgsToPatients', {
      itemsPath: '$.data.organizations.items',
      itemSelector: {
        "org.$": '$$.Map.Item.Value',
        "token.$": "$.data.token.access_token",
        "options.$": "$.context.options",
        "executionId.$": "$.context.executionId",
        "outputConfig.$": "$.context.options.outputConfig"
      },
      resultPath: "$.data.orgPatients"
    });

    // Retrieve Patients for Organization
    const retrievePatientsStep = new LambdaInvoke(this, 'RetrievePatients', {
      lambdaFunction: functions.getFunction('resourceRetriever').function,
      payload: TaskInput.fromObject({
        "resourceType": "Patient",
        "token.$": "$.token",
        "options": {
          "managingOrganization.$": "States.Format('Organization/{}', $.org.id)",
          "_count": 1000
        },
        "state": {
          "executionId.$": "$.executionId"
        }
      }),
      resultSelector: {
        "items.$": "$.Payload.items",
        "pagination.$": "$.Payload.pagination",
        "totalCount.$": "$.Payload.totalCount"
      },
      resultPath: '$.patients',
    });

    // const patientToObservations

    // Optional: Log Patients
    const logPatientsStep = new LambdaInvoke(this, 'LogPatients', {
      lambdaFunction: functions.getFunction('resourceLogger').function,
      payload: TaskInput.fromObject({
        "resources.$": "$.patients.items",
      }),
      resultPath: JsonPath.DISCARD,
    });

    const handleLogPatients = new Choice(this, 'LogPatientsIfSet', {})
      .when(Condition.booleanEquals('$.options.enableLogging', true), logPatientsStep)
      .otherwise(new Pass(this, 'SkipLogPatients', {}));

    // Map over Patients to retrieve Observations
    const patientToObservationsStep = new Map(this, 'PatientToObservations', {
      itemsPath: '$.patients.items',
      itemSelector: {
        "patient.$": '$$.Map.Item.Value',
        "org.$": '$.org',
        "options.$": '$.options',
        "token.$": "$.token",
        "executionId.$": "$.executionId",
        "outputConfig.$": "$.outputConfig"
      },
      resultPath: '$.patientObs',
    });

    // Trim patients after all their observations are processed
    const trimPatientsStep = new Pass(this, 'TrimPatients', {
      parameters: {
        "org.$": "$.org",
        "token.$": "$.token",
        "options.$": "$.options",
        "executionId.$": "$.executionId",
        "outputConfig.$": "$.outputConfig",
        "patients": {
          "trimmed": true,
          "processedCount.$": "States.ArrayLength($.patients.items)"
        },
        "patientObs": {
          "trimmed": true,
          "count.$": "States.ArrayLength($.patientObs)"
        }
      },
      comment: "Remove patient data after all observations processed"
    });

    // Retrieve Observations for Patient
    const retrieveObservationsStep = new LambdaInvoke(this, 'RetrieveObservations', {
      lambdaFunction: functions.getFunction('resourceRetriever').function,
      taskTimeout: Timeout.duration(Duration.seconds(10)),
      payload: TaskInput.fromObject({
        "resourceType": "Observation",
        "token.$": "$.token",
        "options": {
          "patient_id.$": "$.patient.id",
          "_count": 1000
        },
        "state": {
          "executionId.$": "$.executionId"
        }
      }),
      resultSelector: {
        "items.$": "$.Payload.items",
        "pagination.$": "$.Payload.pagination",
        "totalCount.$": "$.Payload.totalCount"
      },
      resultPath: '$.observations',
    });

    // Optional: Log Observations
    const logObservationsStep = new LambdaInvoke(this, 'LogObservations', {
      lambdaFunction: functions.getFunction('resourceLogger').function,
      payload: TaskInput.fromObject({
        "resources.$": "$.observations.items",
      }),
      resultPath: JsonPath.DISCARD,
    });

    const handleLogObs = new Choice(this, 'LogObsIfSet', {})
      .when(Condition.booleanEquals('$.options.enableLogging', true), logObservationsStep)
      .otherwise(new Pass(this, 'SkipLogObs', {}));

    // Route patient+observations data to configured output
    const routePatientDataStep = new LambdaInvoke(this, 'RoutePatientData', {
      lambdaFunction: functions.getFunction('outputRouter').function,
      payload: TaskInput.fromObject({
        "data": {
          "eventType": "patient-with-observations-sync",
          "source": "ThoroughCare-StepFunctions",
          "timestamp.$": "$$.State.EnteredTime",
          "executionId.$": "$.executionId",
          "organizationId.$": "$.org.id",
          "organizationName.$": "$.org.name",
          "patientId.$": "$.patient.id",
          "patient.$": "$.patient",
          "observations.$": "$.observations.items",
        },
        "outputConfig.$": "$.outputConfig"
      }),
      resultPath: '$.routingResult'
    });

    // Trim observations from state after routing (no longer needed)
    const trimObservationsStep = new Pass(this, 'TrimObservations', {
      parameters: {
        "patient.$": "$.patient",
        "org.$": "$.org",
        "options.$": "$.options",
        "token.$": "$.token",
        "executionId.$": "$.executionId",
        "outputConfig.$": "$.outputConfig",
        "observations": {
          "trimmed": true,
          "routedCount.$": "$.routingResult.Payload.itemsRouted"
        }
      },
      comment: "Remove routed observation data to keep state size manageable"
    });

    patientToObservationsStep.itemProcessor(
      retrieveObservationsStep
        .next(handleLogObs.afterwards())
        .next(routePatientDataStep)
        .next(trimObservationsStep)
    );

    orgToPatientsMap.itemProcessor(
      retrievePatientsStep
        .next(handleLogPatients.afterwards())
        .next(patientToObservationsStep)
        .next(trimPatientsStep)
    );

    this.stateMachine = new StateMachine(this, 'PatientStateMachine', {
      definitionBody: DefinitionBody.fromChainable(
        initializeState
          .next(authorizerStep)
          .next(retrieveOrgsStep)
          .next(handleLogOrgs.afterwards())
          .next(simplifyOrgsStep)
          .next(orgToPatientsMap)
      ),
      timeout: Duration.hours(1)
    });
  }
}
