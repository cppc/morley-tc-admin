import {Construct} from "constructs";
import {LambdaInvoke, SqsSendMessage} from "aws-cdk-lib/aws-stepfunctions-tasks";
import {
  Choice,
  Condition,
  DefinitionBody,
  JsonPath,
  Pass,
  StateMachine,
  TaskInput,
  Map, Timeout,
} from "aws-cdk-lib/aws-stepfunctions";
import {Duration} from "aws-cdk-lib";

export class PatientDataPollingStateMachine extends Construct {
  constructor(scope, id, props = {}) {
    super(scope, id);

    const {
      functions,
      queues
    } = props;

    const authorizerStep = new LambdaInvoke(this, 'Authorize', {
      lambdaFunction: functions.getFunction('authorizer').function,
      // resultPath:'$.tok',
      resultSelector: {
        "token.$": '$.Payload'
        // "body.$": '$.Payload'
      },
      resultPath: '$.context',
    });

    const retrieveOrgsStep = new LambdaInvoke(this, 'RetrieveOrgs', {
      lambdaFunction: functions.getFunction('resourceRetriever').function,
      resultSelector: {
        "items.$": "$.Payload",
      },
      payload: TaskInput.fromObject({
        resourceType: "Organization",
        "token.$": "$.context.token.access_token",
        options: {
          _count: 1000,
        }
      }),
      assign: {
        orgassign: JsonPath.stringAt("$.Payload"),
      },
      resultPath: '$.organizations',
    });

    const logOrgsStep = new LambdaInvoke(this, 'LogOrgs', {
      lambdaFunction: functions.getFunction('resourceLogger').function,
      resultSelector: {
        "statusCode.$": "$.StatusCode",
      },
      payload: TaskInput.fromObject({
        resources: JsonPath.stringAt("$.organizations.items"),
      }),
      resultPath: '$.result',
    })

    const handleLogOrgs = new Choice(this, 'LogOrgsIfSet', {})
      .when(Condition.booleanEquals('$.options.log', true), logOrgsStep)
      .otherwise(new Pass(this, 'SkipLogOrgs', {}));

    const orgToPatientsMap = new Map(this, 'MapOrgsToPatients', {
      itemsPath: '$.organizations.items',
      itemSelector: {
        "org.$": '$$.Map.Item.Value',
        "token.$": "$.context.token.access_token",
        "options.$": "$.options",
      },
      resultPath: "$.orgPatients"
    });

    const retrievePatientsStep = new LambdaInvoke(this, 'RetrievePatients', {
      lambdaFunction: functions.getFunction('resourceRetriever').function,
      resultSelector: {
        "items.$": "$.Payload",
      },
      payload: TaskInput.fromObject({
        resourceType: "Patient",
        options: {
          "managingOrganization": JsonPath.format("Organization/{}", JsonPath.stringAt("$.org.id")),
          _count: 1000,
        },
        "token.$": "$.token"
      }),
      resultPath: '$.patients',
    });

    // const patientToObservations

    const logPatientsStep = new LambdaInvoke(this, 'LogPatients', {
      lambdaFunction: functions.getFunction('resourceLogger').function,
      resultSelector: {
        "statusCode.$": "$.StatusCode",
      },
      payload: TaskInput.fromObject({
        "resources.$": "$.patients.items",
      }),
      resultPath: '$.result',
    });

    const handleLogPatients = new Choice(this, 'LogPatientsIfSet', {})
      .when(Condition.booleanEquals('$.options.log', true), logPatientsStep)
      .otherwise(new Pass(this, 'SkipLogPatients', {}));

    const patientToObservationsStep = new Map(this, 'PatientToObservations', {
      itemsPath: '$.patients.items',
      itemSelector: {
        "patient.$": '$$.Map.Item.Value',
        org: JsonPath.stringAt('$.org'),
        options: JsonPath.stringAt('$.options'),
        "token.$": "$.token",
      },
      resultPath: '$.patientObs',
    });

    const retrieveObservationsStep = new LambdaInvoke(this, 'RetrieveObservations', {
      lambdaFunction: functions.getFunction('resourceRetriever').function,
      taskTimeout: Timeout.duration(Duration.seconds(10)),
      resultSelector: {
        "items.$": "$.Payload",
      },
      payload: TaskInput.fromObject({
        resourceType: "Observation",
        options: {
          "patient_id": JsonPath.stringAt("$.patient.id"),
          _count: 1000,
        },
        "token.$": "$.token"
      }),
      resultPath: '$.observations',
    });

    const logObservationsStep = new LambdaInvoke(this, 'LogObservations', {
      lambdaFunction: functions.getFunction('resourceLogger').function,
      resultSelector: {
        "statusCode.$": "$.StatusCode",
      },
      payload: TaskInput.fromObject({
        "resources.$": "$.observations.items",
      }),
      resultPath: '$.result',
    });

    const handleLogObs = new Choice(this, 'LogObsIfSet', {})
      .when(Condition.booleanEquals('$.options.log', true), logObservationsStep)
      .otherwise(new Pass(this, 'SkipLogObs', {}));

    // Queue consolidated patient+observations for processing
    const queuePatientWithObservationsStep = new SqsSendMessage(this, 'QueuePatientWithObservations', {
      queue: queues.getQueue('update'),
      messageBody: TaskInput.fromObject({
        eventType: 'patient-with-observations-sync',
        source: 'ThoroughCare-StepFunctions',
        timestamp: JsonPath.stringAt('$$.State.EnteredTime'),
        organizationId: JsonPath.stringAt('$.org.id'),
        organizationName: JsonPath.stringAt('$.org.name'),
        patientId: JsonPath.stringAt('$.patient.id'),
        patient: JsonPath.stringAt('$.patient'),
        observations: JsonPath.stringAt('$.observations.items'),
        requestId: JsonPath.stringAt('$$.Execution.Name'),
      }),
      resultPath: '$.queueResult'
    });

    patientToObservationsStep.itemProcessor(
      retrieveObservationsStep
        .next(handleLogObs.afterwards())
        .next(queuePatientWithObservationsStep)
    );

    orgToPatientsMap.itemProcessor(
      retrievePatientsStep
        .next(handleLogPatients.afterwards())
        .next(patientToObservationsStep)
    );

    this.stateMachine = new StateMachine(this, 'PatientStateMachine', {
      definitionBody: DefinitionBody.fromChainable(
        // getJobState
        //   .next(handleJobState.afterwards())
        //   .next(logJobStartStep)
        //   .next(authorizerStep)
        authorizerStep
          .next(retrieveOrgsStep)
          .next(handleLogOrgs.afterwards())
          .next(orgToPatientsMap)
      )
    });
  }
}
