/**
 * Assessment Handler
 * Processes SQS messages containing assessment requests
 */

import { BatchProcessor } from '../utils/batch-processor.js';
import { AssessmentService } from '../services/assessment-service.js';
import { QueueService } from '../services/queue-service.js';
import { initializeServices } from '/opt/nodejs/lib/codes.js';

export const handler = async (event, context) => {
  console.log('🏥 Assessment Engine started', {
    requestId: context.awsRequestId,
    eventSource: event.Records ? 'SQS' : event.source || 'Direct',
    recordCount: event.Records?.length || 1
  });

  // Initialize services (from original code)
  await initializeServices();

  const batchProcessor = new BatchProcessor();
  const assessmentService = new AssessmentService();
  const queueService = new QueueService();

  try {
    return await batchProcessor.processBatch(event.Records, async (messageBody) => {
      // Process the assessment
      const result = await assessmentService.processAssessment(messageBody);
      
      // If there's a report to generate, queue it
      if (result.shouldQueueReport && result.reportRequest) {
        const qResponse = await queueService.sendReportRequest(result.reportRequest);

        // Log the queueing for reporting
        if (qResponse && result.reportRequest.reportId) {
          await assessmentService.logAssessmentQueuedForReporting(
            messageBody.patientId,
            messageBody.orgId,
            result.reportRequest.reportId,
            process.env.REPORT_REQUEST_QUEUE_URL,
            qResponse
          );
        }

        console.debug("Report queued:", JSON.stringify(qResponse));
      }

      return result.assessmentResult;
    });
  } catch (error) {
    console.error('❌ Assessment processor failed:', error);
    throw error;
  }
};

export default handler;