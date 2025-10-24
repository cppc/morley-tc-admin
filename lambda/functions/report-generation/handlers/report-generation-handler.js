/**
 * Report Generation Handler
 * Processes SQS messages containing report generation requests
 */

import { ReportService } from '../services/report-service.js';

export const handler = async (event, context) => {
  console.log('Report Generator received SQS event:', JSON.stringify(event, null, 2));

  const reportService = new ReportService();

  try {
    const results = await reportService.processReportBatch(event.Records);

    // Return partial batch failure information if some messages failed
    if (results.failed.length > 0) {
      return {
        batchItemFailures: results.failed.map(failure => ({
          itemIdentifier: failure.messageId
        }))
      };
    }

    return {
      statusCode: 200,
      body: JSON.stringify({
        message: 'PDF Reports generated successfully',
        results
      })
    };
  } catch (error) {
    console.error('❌ Report generation handler failed:', error);
    throw error;
  }
};

export default handler;