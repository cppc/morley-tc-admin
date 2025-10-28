/**
 * Patient Sync Handler
 * Processes SQS messages containing patient updates
 */

import { BatchProcessor } from '../utils/batch-processor.js';
import { PatientService } from '../services/patient-service.js';
import { QueueService } from '../services/queue-service.js';
import { initializeServices } from '/opt/nodejs/lib/codes.js';

export const handler = async (event, context) => {
  console.log('🏥 Patient Record Processor started', {
    requestId: context.awsRequestId,
    eventSource: event.Records ? 'SQS' : event.source || 'Direct',
    recordCount: event.Records?.length || 1
  });

  // Initialize services (from original code)
  await initializeServices();

  const batchProcessor = new BatchProcessor();
  const patientService = new PatientService();
  const queueService = new QueueService();

  try {
    return await batchProcessor.processBatch(event.Records, async (messageBody) => {
      // Process the patient update
      const result = await patientService.processPatientUpdate(messageBody);
      
      // If there were updates, queue for assessment
      if (result.shouldQueue) {
        const assessmentRequest = {
          ...result.patientRecord,
          organizationInfo: result.organizationInfo
        };

        console.debug("Assessment request:", JSON.stringify(assessmentRequest));

        const qResponse = await queueService.sendAssessmentRequest(assessmentRequest);

        // Log the queueing
        if (qResponse) {
          await patientService.logPatientUpdateQueued(
            messageBody.patientId,
            messageBody.organizationId,
            process.env.ASSESSMENT_QUEUE_URL,
            qResponse
          );
        }

        console.debug("Assessment queued:", JSON.stringify(qResponse));
      }

      return result.patientRecord;
    });
  } catch (error) {
    console.error('❌ Patient record processor failed:', error);
    throw error;
  }
};

export default handler;