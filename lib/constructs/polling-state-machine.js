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

    // Log execution start
    const logExecutionStartStep = new LambdaInvoke(this, 'LogExecutionStart', {
      lambdaFunction: functions.getFunction('executionLogger').function,
      payload: TaskInput.fromObject({
        "executionId.$": "$.context.executionId",
        "input.$": "$.context.options"
      }),
      resultPath: '$.workflow.executionLog',
      comment: "Log execution start to DynamoDB"
    });
    
    // Authorize and get token
    const authorizerStep = new LambdaInvoke(this, 'Authorize', {
      lambdaFunction: functions.getFunction('authorizer').function,
      outputPath: '$.Payload',
      resultPath: "$"
    });

    // Build search parameters for Organization retrieval with targeting
    const buildOrgSearchParamsStep = new Pass(this, 'BuildOrgSearchParams', {
      parameters: {
        "context.$": "$.context",
        "workflow.$": "$.workflow",
        "data.$": "$.data",
        "searchParams": {
          "_idArray.$": "$.context.options.targeting.organizationIds"
        }
      },
      comment: "Build searchParams with _idArray if targeting specific organizations"
    });
    
    // Retrieve Organizations (supports pagination with nextUrl and targeting)
    const retrieveOrgsStep = new LambdaInvoke(this, 'RetrieveOrgs', {
      lambdaFunction: functions.getFunction('resourceRetriever').function,
      payload: TaskInput.fromObject({
        "resourceType": "Organization",
        "token.$": "$.data.token.access_token",
        "options.$": "$.context.options.retrievalOptions",
        "searchParams.$": "$.searchParams",
        "workflow.$": "$.workflow",
        "state.$": "$"
      }),
      resultSelector: {
        "items.$": "$.Payload.items",
        "pagination.$": "$.Payload.pagination",
        "totalCount.$": "$.Payload.totalCount"
      },
      resultPath: '$.data.organizations',
    });
    
    // Choice: Apply targeting or retrieve all orgs
    const checkOrgTargeting = new Choice(this, 'CheckOrgTargeting', {
      comment: "Check if targeting specific organizations"
    })
      .when(
        Condition.isPresent('$.context.options.targeting.organizationIds'),
        buildOrgSearchParamsStep.next(retrieveOrgsStep)
      )
      .otherwise(retrieveOrgsStep);

    // Check if pagination data exists before updating
    const checkPaginationExists = new Choice(this, 'CheckPaginationExists', {
      comment: "Handle null pagination (single page response)"
    });
    
    // Update pagination state when pagination data exists
    const updateOrgPaginationStep = new Pass(this, 'UpdateOrgPagination', {
      parameters: {
        "context.$": "$.context",
        "workflow": {
          "currentStep": "ProcessOrganizations",
          "stepData.$": "$.workflow.stepData",
          "pagination": {
            "currentResource": "Organization",
            "currentPage.$": "$.data.organizations.pagination.currentPage",
            "totalRetrieved.$": "States.MathAdd($.workflow.pagination.totalRetrieved, States.ArrayLength($.data.organizations.items))",
            "nextUrl.$": "$.data.organizations.pagination.nextUrl",
            "hasMore.$": "$.data.organizations.pagination.shouldContinue"
          },
          "statistics": {
            "requests.$": "States.MathAdd($.workflow.statistics.requests, 1)",
            "organizations.$": "States.MathAdd($.workflow.statistics.organizations, States.ArrayLength($.data.organizations.items))",
            "patients.$": "$.workflow.statistics.patients",
            "observations.$": "$.workflow.statistics.observations",
            "startTime.$": "$.workflow.statistics.startTime"
          }
        },
        "data.$": "$.data"
      },
      comment: "Update pagination state with current page info and statistics"
    });
    
    // Update pagination state when pagination is null (single page, no more data)
    const updateOrgPaginationNullStep = new Pass(this, 'UpdateOrgPaginationNull', {
      parameters: {
        "context.$": "$.context",
        "workflow": {
          "currentStep": "ProcessOrganizations",
          "stepData.$": "$.workflow.stepData",
          "pagination": {
            "currentResource": "Organization",
            "currentPage": 1,
            "totalRetrieved.$": "States.MathAdd($.workflow.pagination.totalRetrieved, States.ArrayLength($.data.organizations.items))",
            "nextUrl": null,
            "hasMore": false
          },
          "statistics": {
            "requests.$": "States.MathAdd($.workflow.statistics.requests, 1)",
            "organizations.$": "States.MathAdd($.workflow.statistics.organizations, States.ArrayLength($.data.organizations.items))",
            "patients.$": "$.workflow.statistics.patients",
            "observations.$": "$.workflow.statistics.observations",
            "startTime.$": "$.workflow.statistics.startTime"
          }
        },
        "data.$": "$.data"
      },
      comment: "Update pagination state with defaults when pagination is null"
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

    // Trim organizations after processing current page
    const trimProcessedOrgsStep = new Pass(this, 'TrimProcessedOrgs', {
      parameters: {
        "context.$": "$.context",
        "workflow.$": "$.workflow",
        "data": {
          "token.$": "$.data.token",
          "organizations": [],
          "patients.$": "$.data.patients",
          "observations.$": "$.data.observations"
        }
      },
      comment: "Remove processed organizations from state before next page"
    });

    // Check if more organization pages should be fetched
    const checkOrgPaginationStep = new Choice(this, 'CheckOrgPagination', {
      comment: "Loop back for next page if hasMore is true"
    })
      .when(
        Condition.booleanEquals('$.workflow.pagination.hasMore', true),
        retrieveOrgsStep
      )
      .otherwise(new Pass(this, 'OrgPaginationComplete', {
        comment: "All organization pages retrieved and processed"
      }));

    // Map over Organizations to retrieve Patients
    const orgToPatientsMap = new Map(this, 'MapOrgsToPatients', {
      itemsPath: '$.data.organizations.items',
      itemSelector: {
        "org.$": '$$.Map.Item.Value',
        "token.$": "$.data.token.access_token",
        "options.$": "$.context.options",
        "executionId.$": "$.context.executionId",
        "outputConfig.$": "$.context.options.outputConfig",
        "patientPagination": {
          "currentPage": 0,
          "totalRetrieved": 0,
          "nextUrl": null,
          "hasMore": true
        }
      },
      resultPath: "$.data.orgPatients"
    });

    // Retrieve Patients for Organization (supports pagination)
    const retrievePatientsStep = new LambdaInvoke(this, 'RetrievePatients', {
      lambdaFunction: functions.getFunction('resourceRetriever').function,
      payload: TaskInput.fromObject({
        "resourceType": "Patient",
        "token.$": "$.token",
        "options.$": "$.options.retrievalOptions",
        "searchParams": {
          "managingOrganization.$": "States.Format('Organization/{}', $.org.id)"
        },
        "workflow": {
          "pagination.$": "$.patientPagination"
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

    // Check if patient pagination data exists
    const checkPatientPaginationExists = new Choice(this, 'CheckPatientPaginationExists', {
      comment: "Handle null pagination for patients"
    });
    
    // Update patient pagination when pagination exists
    const updatePatientPaginationStep = new Pass(this, 'UpdatePatientPagination', {
      parameters: {
        "org.$": "$.org",
        "token.$": "$.token",
        "options.$": "$.options",
        "executionId.$": "$.executionId",
        "outputConfig.$": "$.outputConfig",
        "patientPagination": {
          "currentPage.$": "$.patients.pagination.currentPage",
          "totalRetrieved.$": "States.MathAdd($.patientPagination.totalRetrieved, States.ArrayLength($.patients.items))",
          "nextUrl.$": "$.patients.pagination.nextUrl",
          "hasMore.$": "$.patients.pagination.shouldContinue"
        },
        "patients.$": "$.patients"
      }
    });
    
    // Update patient pagination when null (no more pages)
    const updatePatientPaginationNullStep = new Pass(this, 'UpdatePatientPaginationNull', {
      parameters: {
        "org.$": "$.org",
        "token.$": "$.token",
        "options.$": "$.options",
        "executionId.$": "$.executionId",
        "outputConfig.$": "$.outputConfig",
        "patientPagination": {
          "currentPage": 1,
          "totalRetrieved.$": "States.MathAdd($.patientPagination.totalRetrieved, States.ArrayLength($.patients.items))",
          "nextUrl": null,
          "hasMore": false
        },
        "patients.$": "$.patients"
      }
    });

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

    // Trim processed patients from current page
    const trimProcessedPatientsStep = new Pass(this, 'TrimProcessedPatients', {
      parameters: {
        "org.$": "$.org",
        "token.$": "$.token",
        "options.$": "$.options",
        "executionId.$": "$.executionId",
        "outputConfig.$": "$.outputConfig",
        "patientPagination.$": "$.patientPagination",
        "patients": {
          "items": [],
          "pagination": null,
          "totalCount": 0
        }
      },
      comment: "Remove patient data before fetching next page"
    });
    
    // Check if more patient pages should be fetched
    const checkPatientPaginationStep = new Choice(this, 'CheckPatientPagination', {
      comment: "Loop back for next patient page if hasMore is true"
    })
      .when(
        Condition.booleanEquals('$.patientPagination.hasMore', true),
        retrievePatientsStep
      )
      .otherwise(new Pass(this, 'PatientPaginationComplete', {
        comment: "All patient pages for this org retrieved"
      }));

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
    
    // Wire patient pagination choice routing
    checkPatientPaginationExists
      .when(
        Condition.isNotNull('$.patients.pagination'),
        updatePatientPaginationStep
      )
      .otherwise(updatePatientPaginationNullStep);
    
    // Both patient pagination update paths merge here
    const afterPatientPaginationUpdate = handleLogPatients.afterwards()
      .next(patientToObservationsStep)
      .next(trimProcessedPatientsStep)
      .next(checkPatientPaginationStep);
    
    updatePatientPaginationStep.next(afterPatientPaginationUpdate);
    updatePatientPaginationNullStep.next(afterPatientPaginationUpdate);

    // Wire up org processing with patient pagination loop
    orgToPatientsMap.itemProcessor(
      retrievePatientsStep
        .next(checkPatientPaginationExists)
        // Patient pagination loop:
        // RetrievePatients -> CheckPaginationExists -> UpdatePatientPagination 
        // -> LogPatients -> MapPatients -> TrimProcessedPatients -> CheckPatientPagination
        // Loop continues until hasMore=false
    );

    // Wire checkPaginationExists to route to correct update step
    checkPaginationExists
      .when(
        Condition.isNotNull('$.data.organizations.pagination'),
        updateOrgPaginationStep
      )
      .otherwise(updateOrgPaginationNullStep);
    
    // Both update paths merge here before continuing
    const afterPaginationUpdate = handleLogOrgs.afterwards()
      .next(orgToPatientsMap)
      .next(trimProcessedOrgsStep)
      .next(checkOrgPaginationStep);
    
    updateOrgPaginationStep.next(afterPaginationUpdate);
    updateOrgPaginationNullStep.next(afterPaginationUpdate);

    // Wire pagination flow for organizations
    retrieveOrgsStep
      .next(checkPaginationExists);

    this.stateMachine = new StateMachine(this, 'PatientStateMachine', {
      definitionBody: DefinitionBody.fromChainable(
        initializeState
          .next(logExecutionStartStep)
          .next(authorizerStep)
          .next(checkOrgTargeting)
          // Execution flow:
          // Initialize -> LogExecutionStart -> Authorize -> CheckOrgTargeting
          // Targeting check routes to:
          // - BuildOrgSearchParams (if targeting) -> RetrieveOrgs
          // - RetrieveOrgs directly (if no targeting)
          // Pagination loop wired above:
          // RetrieveOrgs -> UpdatePagination -> Log -> MapOrgs -> Trim -> CheckPagination
          // Loop continues until hasMore=false
      ),
      timeout: Duration.hours(1)
    });
    
    // Export state machine ARN for replay function
    this.stateMachineArn = this.stateMachine.stateMachineArn;
  }
}
