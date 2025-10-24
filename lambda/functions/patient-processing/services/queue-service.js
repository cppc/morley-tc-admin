/**
 * SQS Queue Management Service
 * Handles sending messages to various SQS queues with error handling and retry logic
 */

import { SendMessageCommand, SQSClient } from "@aws-sdk/client-sqs";

export class QueueService {
  constructor(options = {}) {
    this.sqsClient = options.sqsClient || new SQSClient({});
    this.maxRetries = options.maxRetries || 3;
    this.retryDelay = options.retryDelay || 1000;
  }

  /**
   * Send a message to an SQS queue with retry logic
   * @param {string} queueUrl - SQS queue URL
   * @param {Object} messageBody - Message body object
   * @param {Object} messageAttributes - Optional message attributes
   * @param {Object} options - Send options
   * @returns {string|null} Message ID if successful, null if failed
   */
  async sendMessage(queueUrl, messageBody, messageAttributes = {}, options = {}) {
    if (!queueUrl) {
      console.error('Queue URL is required');
      return null;
    }

    const {
      retries = this.maxRetries,
      delayMs = this.retryDelay,
      enableLogging = true
    } = options;

    const messageBodyString = typeof messageBody === 'string' 
      ? messageBody 
      : JSON.stringify(messageBody);

    let lastError;
    
    for (let attempt = 1; attempt <= retries + 1; attempt++) {
      try {
        const input = {
          MessageAttributes: messageAttributes,
          MessageBody: messageBodyString,
          QueueUrl: queueUrl
        };

        if (enableLogging && attempt > 1) {
          console.log(`🔄 Retrying SQS message send (attempt ${attempt}/${retries + 1})`);
        }

        const response = await this.sqsClient.send(new SendMessageCommand(input));
        
        if (enableLogging) {
          console.log('✅ SQS message sent successfully:', {
            messageId: response.MessageId,
            queueUrl: this.maskQueueUrl(queueUrl),
            attempt
          });
        }

        return response.MessageId;

      } catch (error) {
        lastError = error;
        
        if (attempt <= retries) {
          console.warn(`⚠️ SQS message send failed (attempt ${attempt}/${retries + 1}):`, error.message);
          await this.delay(delayMs * Math.pow(2, attempt - 1)); // Exponential backoff
        }
      }
    }

    console.error(`❌ Failed to send SQS message after ${retries + 1} attempts:`, {
      error: lastError.message,
      stack: lastError.stack,
      queueUrl: this.maskQueueUrl(queueUrl)
    });

    return null;
  }

  /**
   * Send assessment request to assessment queue
   * @param {Object} assessmentRequest - Assessment request data
   * @returns {string|null} Message ID if successful
   */
  async sendAssessmentRequest(assessmentRequest) {
    const queueUrl = process.env.ASSESSMENT_QUEUE_URL;
    
    if (!queueUrl) {
      console.error('ASSESSMENT_QUEUE_URL environment variable not set');
      return null;
    }

    return await this.sendMessage(queueUrl, assessmentRequest, {}, {
      enableLogging: true
    });
  }

  /**
   * Send report generation request to report queue
   * @param {Object} reportRequest - Report generation request data
   * @returns {string|null} Message ID if successful
   */
  async sendReportRequest(reportRequest) {
    const queueUrl = process.env.REPORT_REQUEST_QUEUE_URL;
    
    if (!queueUrl) {
      console.error('REPORT_REQUEST_QUEUE_URL environment variable not set');
      return null;
    }

    return await this.sendMessage(queueUrl, reportRequest, {}, {
      enableLogging: true
    });
  }

  /**
   * Send patient update to patient processing queue
   * @param {Object} patientUpdate - Patient update data
   * @returns {string|null} Message ID if successful
   */
  async sendPatientUpdate(patientUpdate) {
    const queueUrl = process.env.PATIENT_UPDATE_QUEUE_URL;
    
    if (!queueUrl) {
      console.error('PATIENT_UPDATE_QUEUE_URL environment variable not set');
      return null;
    }

    return await this.sendMessage(queueUrl, patientUpdate, {}, {
      enableLogging: true
    });
  }

  /**
   * Send message with custom message attributes
   * @param {string} queueUrl - SQS queue URL
   * @param {Object} messageBody - Message body
   * @param {Object} attributes - Message attributes
   * @returns {string|null} Message ID if successful
   */
  async sendMessageWithAttributes(queueUrl, messageBody, attributes) {
    const messageAttributes = this.formatMessageAttributes(attributes);
    return await this.sendMessage(queueUrl, messageBody, messageAttributes);
  }

  /**
   * Format attributes for SQS message attributes format
   * @param {Object} attributes - Simple key-value attributes
   * @returns {Object} Formatted SQS message attributes
   */
  formatMessageAttributes(attributes) {
    const formatted = {};
    
    for (const [key, value] of Object.entries(attributes)) {
      if (typeof value === 'string') {
        formatted[key] = {
          StringValue: value,
          DataType: 'String'
        };
      } else if (typeof value === 'number') {
        formatted[key] = {
          StringValue: value.toString(),
          DataType: 'Number'
        };
      }
    }
    
    return formatted;
  }

  /**
   * Mask sensitive parts of queue URL for logging
   * @param {string} queueUrl - Queue URL to mask
   * @returns {string} Masked URL
   */
  maskQueueUrl(queueUrl) {
    if (!queueUrl) return 'undefined';
    
    try {
      const url = new URL(queueUrl);
      return `${url.protocol}//${url.host}/***.${url.pathname.split('/').pop()}`;
    } catch (error) {
      return 'invalid-url';
    }
  }

  /**
   * Delay utility for retry logic
   * @param {number} ms - Milliseconds to delay
   * @returns {Promise} Promise that resolves after delay
   */
  async delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Validate message structure before sending
   * @param {Object} messageBody - Message to validate
   * @param {Array} requiredFields - Required fields in message
   * @returns {boolean} Whether message is valid
   */
  validateMessage(messageBody, requiredFields = []) {
    if (!messageBody || typeof messageBody !== 'object') {
      console.error('Invalid message body: must be an object');
      return false;
    }

    for (const field of requiredFields) {
      if (!(field in messageBody)) {
        console.error(`Missing required field in message: ${field}`);
        return false;
      }
    }

    return true;
  }

  /**
   * Send message with validation
   * @param {string} queueUrl - Queue URL
   * @param {Object} messageBody - Message body
   * @param {Array} requiredFields - Required fields to validate
   * @param {Object} options - Send options
   * @returns {string|null} Message ID if successful
   */
  async sendValidatedMessage(queueUrl, messageBody, requiredFields = [], options = {}) {
    if (!this.validateMessage(messageBody, requiredFields)) {
      return null;
    }

    return await this.sendMessage(queueUrl, messageBody, {}, options);
  }
}

export default QueueService;