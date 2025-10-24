/**
 * Generic Batch Processor for SQS Message Handling
 * Provides reusable batch processing logic with error handling and reporting
 */

export class BatchProcessor {
  constructor() {
    this.name = 'BatchProcessor';
  }

  /**
   * Process a batch of SQS records with error handling and retry logic
   * @param {Array} records - SQS records to process
   * @param {Function} processCallback - Function to process individual message body
   * @param {Object} options - Processing options
   * @returns {Object} Batch processing results
   */
  async processBatch(records, processCallback, options = {}) {
    const processingStartTime = Date.now();
    const {
      enableFailureReporting = true,
      logProgress = true,
      maxRetries = 0
    } = options;

    const results = {
      processed: 0,
      failed: 0,
      records: [],
      errors: []
    };

    if (logProgress) {
      console.log(`📬 Processing ${records.length} SQS records`);
    }

    for (const record of records) {
      let retryCount = 0;
      let processed = false;
      
      while (!processed && retryCount <= maxRetries) {
        try {
          const messageBody = JSON.parse(record.body);
          
          if (logProgress) {
            console.log('📝 Processing SQS message:', {
              messageId: record.messageId,
              attempt: retryCount + 1,
              patientId: messageBody.patientId,
              eventType: messageBody.eventType,
              hasPatient: !!messageBody.patient,
              observationCount: messageBody.observations?.length || 0
            });
          }

          const result = await processCallback(messageBody);

          results.processed++;
          results.records.push({
            messageId: record.messageId,
            patientId: messageBody.patientId,
            status: 'success',
            attempts: retryCount + 1,
            recordId: result?.recordId
          });

          processed = true;

        } catch (error) {
          retryCount++;
          
          if (retryCount > maxRetries) {
            console.error('❌ Failed to process SQS record after retries:', record.messageId, error);
            results.failed++;
            results.errors.push({
              messageId: record.messageId,
              error: error.message,
              stack: error.stack,
              attempts: retryCount
            });
            processed = true;
          } else {
            console.warn(`⚠️ Retrying SQS record processing (${retryCount}/${maxRetries}):`, record.messageId);
            // Add exponential backoff if needed
            await this.delay(Math.pow(2, retryCount - 1) * 1000);
          }
        }
      }
    }

    const processingTime = Date.now() - processingStartTime;
    
    if (logProgress) {
      console.log('✅ SQS batch processing complete:', {
        ...results,
        processingTimeMs: processingTime
      });
    }

    return this.formatBatchResponse(results, processingTime, enableFailureReporting);
  }

  /**
   * Format the batch response according to SQS batch processing standards
   * @param {Object} results - Processing results
   * @param {number} processingTime - Processing time in milliseconds
   * @param {boolean} enableFailureReporting - Whether to include failure reporting
   * @returns {Object} Formatted response
   */
  formatBatchResponse(results, processingTime, enableFailureReporting) {
    const response = {
      statusCode: results.failed > 0 ? 207 : 200, // 207 = Multi-Status
      summary: {
        total: results.processed + results.failed,
        processed: results.processed,
        failed: results.failed,
        processingTimeMs: processingTime
      }
    };

    // Include batch item failures for SQS partial batch failure handling
    if (enableFailureReporting && results.failed > 0) {
      response.batchItemFailures = results.errors.map(e => ({
        itemIdentifier: e.messageId
      }));
    }

    return response;
  }

  /**
   * Simple delay utility for retry logic
   * @param {number} ms - Milliseconds to delay
   * @returns {Promise} Promise that resolves after delay
   */
  async delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Validate SQS record structure
   * @param {Object} record - SQS record to validate
   * @returns {boolean} Whether record is valid
   */
  validateRecord(record) {
    if (!record.messageId || !record.body) {
      console.error('Invalid SQS record structure:', record);
      return false;
    }

    try {
      JSON.parse(record.body);
      return true;
    } catch (error) {
      console.error('Invalid JSON in SQS record body:', record.messageId, error);
      return false;
    }
  }

  /**
   * Process records with validation
   * @param {Array} records - Records to process
   * @param {Function} processCallback - Processing callback
   * @param {Object} options - Processing options
   * @returns {Object} Batch results
   */
  async processBatchWithValidation(records, processCallback, options = {}) {
    const validRecords = records.filter(record => this.validateRecord(record));
    const invalidRecords = records.filter(record => !this.validateRecord(record));

    if (invalidRecords.length > 0) {
      console.warn(`⚠️ Skipping ${invalidRecords.length} invalid SQS records`);
    }

    return await this.processBatch(validRecords, processCallback, options);
  }
}

export default BatchProcessor;