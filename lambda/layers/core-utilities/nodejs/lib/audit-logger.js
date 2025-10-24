import { DynamoDBClient, PutItemCommand } from "@aws-sdk/client-dynamodb";
import { marshall } from "@aws-sdk/util-dynamodb";

// Initialize DynamoDB client
const dynamoClient = new DynamoDBClient({});

// Get audit log table name from environment
const AUDIT_LOG_TABLE_NAME = process.env.AUDIT_LOG_TABLE_NAME || `${process.env.DYNAMO_TABLE_PREFIX}-AuditLog`;

/**
 * Log an audit event to the audit log table
 * @param {string} eventType - Type of event (polling-event, fhir-request, error)
 * @param {object} details - Event details to log
 * @param {string} userId - User ID (defaults to 'system' for automated processes)
 */
export const logAuditEvent = async (eventType, details, userId = 'system') => {
  try {
    const timestamp = new Date().toISOString();
    const PK = `${timestamp.split('T')[0]}#${eventType}`;
    const SK = `${timestamp}#${Math.random().toString(36).substring(2, 9)}`;

    await dynamoClient.send(new PutItemCommand({
      TableName: AUDIT_LOG_TABLE_NAME,
      Item: marshall({
        PK,
        SK,
        eventType,
        timestamp,
        userId,
        details: JSON.stringify(details)
      })
    }));
  } catch (error) {
    // Don't fail the main operation if audit logging fails
    console.error('Failed to log audit event:', error);
  }
};

/**
 * Log FHIR API request audit event
 * @param {string} method - HTTP method
 * @param {string} endpoint - API endpoint
 * @param {string} status - Response status
 * @param {object} additionalDetails - Additional event details
 */
export const logFhirRequest = async (method, endpoint, status, additionalDetails = {}) => {
  await logAuditEvent('polling-event', {
    action: 'fhir-request',
    method,
    endpoint,
    status,
    ...additionalDetails
  });
};

/**
 * Log polling cycle start
 * @param {object} details - Polling details
 */
export const logPollingStart = async (details = {}) => {
  await logAuditEvent('polling-event', {
    action: 'polling-started',
    ...details
  });
};

/**
 * Log polling cycle completion
 * @param {object} details - Polling completion details
 */
export const logPollingComplete = async (details = {}) => {
  await logAuditEvent('polling-event', {
    action: 'polling-completed',
    ...details
  });
};

/**
 * Log error events
 * @param {Error} error - Error object
 * @param {object} context - Error context
 */
export const logError = async (error, context = {}) => {
  await logAuditEvent('error', {
    error: error.message,
    stack: error.stack,
    ...context
  });
};

// Patient Data Flow Audit Events

/**
 * Log patient update received event
 * @param {object} patientUpdate - Patient update details
 */
export const logPatientUpdateReceived = async (patientUpdate) => {
  await logAuditEvent('patient-update', {
    action: 'patient-update-received',
    patientId: patientUpdate.patientId,
    organizationId: patientUpdate.organizationId,
    eventType: patientUpdate.eventType,
    observationCount: patientUpdate.observations?.length || 0,
    source: patientUpdate.source,
    syncType: patientUpdate.syncType
  });
};

/**
 * Log patient update queued for processing
 * @param {string} patientId - Patient ID
 * @param {string} organizationId - Organization ID
 * @param {string} queueUrl - Queue URL
 * @param {string} messageId - SQS Message ID
 */
export const logPatientUpdateQueued = async (patientId, organizationId, queueUrl, messageId) => {
  await logAuditEvent('patient-update', {
    action: 'patient-update-queued',
    patientId,
    organizationId,
    queueUrl,
    messageId,
    queueType: 'assessment'
  });
};

/**
 * Log assessment request received event
 * @param {object} assessmentRequest - Assessment request details
 */
export const logAssessmentRequestReceived = async (assessmentRequest) => {
  await logAuditEvent('assessment', {
    action: 'assessment-request-received',
    patientId: assessmentRequest.patientId,
    organizationId: assessmentRequest.orgId,
    observationCount: assessmentRequest.observations?.length || 0,
    hasPatientData: !!assessmentRequest.patient
  });
};

/**
 * Log classifier call started
 * @param {string} classifierType - Type of classifier (e.g., 'sepsis')
 * @param {string} patientId - Patient ID
 * @param {array} values - Input values for classifier
 */
export const logClassifierCallStarted = async (classifierType, patientId, values) => {
  await logAuditEvent('classifier', {
    action: 'classifier-call-started',
    classifierType,
    patientId,
    inputValueCount: values?.length || 0,
    inputKeys: values?.map(v => v.key) || []
  });
};

/**
 * Log classifier result
 * @param {string} classifierType - Type of classifier (e.g., 'sepsis')
 * @param {string} patientId - Patient ID
 * @param {object} result - Classifier result
 */
export const logClassifierResult = async (classifierType, patientId, result) => {
  await logAuditEvent('classifier', {
    action: 'classifier-result',
    classifierType,
    patientId,
    riskStatus: result?.status,
    success: !!result
  });
};

/**
 * Log assessment queued for report generation
 * @param {string} patientId - Patient ID
 * @param {string} organizationId - Organization ID
 * @param {string} reportId - Report ID
 * @param {string} queueUrl - Queue URL
 * @param {string} messageId - SQS Message ID
 */
export const logAssessmentQueuedForReporting = async (patientId, organizationId, reportId, queueUrl, messageId) => {
  await logAuditEvent('assessment', {
    action: 'assessment-queued-for-reporting',
    patientId,
    organizationId,
    reportId,
    queueUrl,
    messageId
  });
};

/**
 * Log patient record creation
 * @param {object} patientRecord - Patient record details
 */
export const logPatientRecordCreated = async (patientRecord) => {
  await logAuditEvent('patient-record', {
    action: 'patient-record-created',
    patientId: patientRecord.patientId,
    organizationId: patientRecord.orgId,
    observationCount: patientRecord.observations?.length || 0,
    hasAssessment: !!patientRecord.assessment?.code
  });
};

/**
 * Log patient record update
 * @param {object} patientRecord - Patient record details
 * @param {object} updateData - Update data
 */
export const logPatientRecordUpdated = async (patientRecord, updateData) => {
  await logAuditEvent('patient-record', {
    action: 'patient-record-updated',
    patientId: patientRecord.patientId,
    organizationId: patientRecord.orgId,
    hasNewObservations: !!updateData.observations,
    hasAssessmentUpdate: !!updateData.assessment,
    assessmentCode: updateData.assessment?.code,
    assessmentResult: updateData.assessment?.result?.status
  });
};
