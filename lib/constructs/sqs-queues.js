import {Construct} from "constructs";
import {Queue} from "aws-cdk-lib/aws-sqs";
import {Duration} from "aws-cdk-lib";

export class PatientDataQueues extends Construct {

  queues = {};

  addQueue = (id, name, options = {}) => {
    const q = new Queue(this, name, options);
    this.queues[id] = q;
    return q;
  }
  getQueue = (id) => this.queues[id];

  constructor(scope, id, props = {}) {
    super(scope, id);
    /**
     * Dead Letter Queue for failed patient processing
     */
    const patientProcessingDLQ= this.addQueue('DLQ', 'PatientProcessingDLQ', {
      queueName: props.prefix + '-patient-processing-dlq',
      retentionPeriod: Duration.days(14) // Keep failed messages for 14 days
    });

    /**
     * Patient Update Queue - receives patient data changes from Step Functions
     */
    this.addQueue('update', 'PatientUpdateQueue', {
      queueName: props.prefix + '-patient-updates',
      visibilityTimeout: Duration.minutes(15), // Longer timeout for complex processing
      messageRetentionPeriod: Duration.days(4),
      deadLetterQueue: {
        queue: patientProcessingDLQ,
        maxReceiveCount: 3 // Retry 3 times before DLQ
      }
    });

    this.addQueue('assessment-request', 'PatientAssessmentRequestQueue', {
      queueName: props.prefix + '-patient-assessment-request',
      visibilityTimeout: Duration.minutes(15), // Longer timeout for complex processing
      messageRetentionPeriod: Duration.days(4),
      deadLetterQueue: {
        queue: patientProcessingDLQ,
        maxReceiveCount: 3 // Retry 3 times before DLQ
      }
    });

    /**
     * Report Generation Queue - for PDF report generation
     */
    this.addQueue('report-generation', 'ReportGenerationQueue', {
      queueName: props.prefix + '-report-generation',
      visibilityTimeout: Duration.minutes(20), // Must be longer than Lambda function timeout (15 min)
      messageRetentionPeriod: Duration.days(4),
      deadLetterQueue: {
        queue: patientProcessingDLQ,
        maxReceiveCount: 3
      }
    });
  }

  outputs() {
    return [
      ['PatientUpdateQueueUrl', this.getQueue('update').queueUrl],
      ['AssessmentRequestQueueUrl', this.getQueue('assessment-request').queueUrl],
      ['ReportGenerationQueueUrl', this.getQueue('report-generation').queueUrl],
      ['PatientProcessingDLQUrl', this.getQueue('DLQ').queueUrl],
    ];
  }
}
