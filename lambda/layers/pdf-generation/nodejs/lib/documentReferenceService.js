/**
 * DocumentReference Service for PDF Generation Layer
 * Clean separation between FHIR resources and DynamoDB storage
 */

import {DynamoDBClient} from '@aws-sdk/client-dynamodb';
import {DynamoDBDocumentClient, PutCommand, GetCommand, QueryCommand, UpdateCommand} from '@aws-sdk/lib-dynamodb';
import { getCurrentTimestamp, createTimestampRecord } from '/opt/nodejs/lib/utils/dateTimeUtils.js';

export class DocumentReferenceService {
  constructor(tableName, region = 'us-east-1') {
    this.tableName = tableName;
    this.client = DynamoDBDocumentClient.from(
      new DynamoDBClient({region}),
      {
        marshallOptions: {
          removeUndefinedValues: true
        }
      }
    );

    // Counter key for auto-incrementing IDs
    this.counterKey = {PK: 'COUNTER', SK: 'DOCUMENT_REFERENCE_ID'};
  }

  /**
   * Convert FHIR DocumentReference to DynamoDB storage format
   * @param {Object} documentReference - FHIR DocumentReference resource
   * @param {string} organizationId - Organization ID for storage
   * @param {string} patientId - Patient ID for storage
   * @returns {Object} DynamoDB storage record
   */
  _toStorageFormat(documentReference, organizationId, patientId) {
    const timestamps = createTimestampRecord(documentReference.createdAt ? documentReference : null);
    return {
      // FHIR resource data
      ...documentReference,
      // DynamoDB storage metadata
      PK: `DOC#${documentReference.id}`,
      SK: `ORG#${organizationId}#PAT#${patientId}`,
      organizationId,
      patientId,
      ...timestamps
    };
  }

  /**
   * Convert DynamoDB storage format to clean FHIR DocumentReference
   * @param {Object} storageRecord - DynamoDB record
   * @returns {Object} Clean FHIR DocumentReference resource
   */
  _toFhirFormat(storageRecord) {
    if (!storageRecord) return null;

    // Create a clean FHIR resource by excluding DynamoDB storage fields
    const {PK, SK, organizationId, patientId, createdAt, updatedAt, ...fhirResource} = storageRecord;
    return fhirResource;
  }

  /**
   * Extract storage metadata from DynamoDB record
   * @param {Object} storageRecord - DynamoDB record
   * @returns {Object} Storage metadata
   */
  _extractStorageMetadata(storageRecord) {
    if (!storageRecord) return null;

    return {
      PK: storageRecord.PK,
      SK: storageRecord.SK,
      organizationId: storageRecord.organizationId,
      patientId: storageRecord.patientId,
      createdAt: storageRecord.createdAt,
      updatedAt: storageRecord.updatedAt
    };
  }

  /**
   * Get next available ID for DocumentReference
   */
  async getNextId() {
    try {
      const result = await this.client.send(new UpdateCommand({
        TableName: this.tableName,
        Key: this.counterKey,
        UpdateExpression: 'ADD #counter :inc',
        ExpressionAttributeNames: {
          '#counter': 'counter'
        },
        ExpressionAttributeValues: {
          ':inc': 1
        },
        ReturnValues: 'UPDATED_NEW'
      }));

      return result.Attributes?.counter || 1;
    } catch (error) {
      // If counter doesn't exist, initialize it
      if (error.name === 'ConditionalCheckFailedException') {
        await this.client.send(new PutCommand({
          TableName: this.tableName,
          Item: {
            ...this.counterKey,
            counter: 1
          }
        }));
        return 1;
      }
      throw error;
    }
  }

  /**
   * Create a new DocumentReference with auto-generated ID
   * @param {string} organizationId - Organization ID
   * @param {string} patientId - Patient ID
   * @param {Object} documentReferenceData - FHIR DocumentReference data
   * @returns {Promise<Object>} Clean FHIR DocumentReference resource
   */
  async createDocumentReference(organizationId, patientId, documentReferenceData = {}) {
    const id = await this.getNextId();
    const now = getCurrentTimestamp();

    // Create clean FHIR DocumentReference resource
    const documentReference = {
      resourceType: 'DocumentReference',
      id: id.toString(),
      status: 'current',
      type: {
        coding: [{
          system: 'document-types',
          code: 'Other',
          // display: this.getDisplayName(reportType)
        }]
      },
      subject: {
        reference: `Patient/${patientId}`
      },
      date: now,
      content: [],
      ...documentReferenceData
    };

    // Convert to storage format and persist
    const storageRecord = this._toStorageFormat(documentReference, organizationId, patientId);
    await this.client.send(new PutCommand({
      TableName: this.tableName,
      Item: storageRecord
    }));

    return documentReference; // Return clean FHIR resource
  }

  /**
   * Initialize a DocumentReference for report generation
   * This is the primary method used by the report generator
   * @param {string} organizationId - Organization ID
   * @param {string} patientId - Patient ID
   * @param {string} reportType - Type of report (e.g., 'lab-results', 'risk-assessment')
   * @param {Object} additionalData - Additional FHIR DocumentReference fields
   * @returns {Promise<Object>} Clean FHIR DocumentReference resource
   */
  async initializeDocumentReference(organizationId, patientId, reportType = 'report', additionalData = {}) {
    return await this.createDocumentReference(organizationId, patientId, {
      type: {
        coding: [{
          system: 'http://morley.com/document-types',
          code: reportType,
          display: this.getDisplayName(reportType)
        }]
      },
      category: [{
        coding: [{
          system: 'http://hl7.org/fhir/document-section',
          code: 'summary',
          display: 'Summary'
        }]
      }],
      description: `${this.getDisplayName(reportType)} generated by Morley AI`,
      // Note: No author field - this was intentionally removed from the original pdf-generation version
      ...additionalData
    });
  }

  /**
   * Create a DocumentReference with base64 PDF content in one step
   * Efficient method that combines initialization and content population
   * @param {string} organizationId - Organization ID
   * @param {string} patientId - Patient ID
   * @param {string} base64PdfData - Base64 encoded PDF data
   * @param {Object} reportData - Report generation data
   * @param {string} reportType - Type of report (e.g., 'lab-results', 'risk-assessment')
   * @param {number} [pdfSize] - Optional PDF size in bytes (calculated if not provided)
   * @param {Object} [additionalData] - Additional FHIR DocumentReference fields
   * @returns {Promise<Object>} Complete FHIR DocumentReference with base64 content
   */
  async createDocumentReferenceWithBase64Content(organizationId, patientId, base64PdfData, reportData, reportType = 'report', pdfSize = null, additionalData = {}) {
    // Calculate PDF size if not provided
    const calculatedSize = pdfSize || Math.round((base64PdfData.length * 3) / 4);

    const documentReferenceData = {
      type: {
        coding: [{
          system: 'http://morley.com/document-types',
          code: reportType,
          display: this.getDisplayName(reportType)
        }]
      },
      category: [{
        coding: [{
          system: 'http://hl7.org/fhir/document-section',
          code: 'summary',
          display: 'Summary'
        }]
      }],
      description: `${this.getDisplayName(reportType)} generated by Morley AI`,
      content: [{
        attachment: {
          contentType: 'application/pdf',
          data: base64PdfData,
          title: `${reportData.reportType || 'Report'} - ${reportData.patient.name?.[0]?.family || 'Patient'}`,
          size: calculatedSize,
          creation: new Date().toISOString()
        }
      }],
      ...additionalData
    };

    return await this.createDocumentReference(organizationId, patientId, documentReferenceData);
  }

  /**
   * Update DocumentReference with content (PDF URL and metadata)
   * @param {Object} documentReference - Clean FHIR DocumentReference resource
   * @param {string} organizationId - Organization ID
   * @param {Object} uploadResult - S3 upload result with download URL
   * @param {Object} reportData - Report generation data
   * @returns {Promise<Object>} Updated clean FHIR DocumentReference resource
   */
  async updateDocumentReferenceContent(documentReference, organizationId, uploadResult, reportData) {
    const updates = {
      content: [{
        attachment: {
          contentType: 'application/pdf',
          url: uploadResult.downloadUrl,
          title: `${reportData.reportType || 'Report'} - ${reportData.patient.name?.[0]?.family || 'Patient'}`,
          size: uploadResult.size,
          creation: new Date().toISOString()
        }
      }]
    };

    // Update the record and return clean FHIR format
    const updatedRecord = await this.updateDocumentReference(
      documentReference.id,
      organizationId,
      documentReference.subject?.reference?.split('/')[1] || reportData.patient?.id,
      updates
    );

    return this._toFhirFormat(updatedRecord);
  }

  /**
   * Update DocumentReference with base64 PDF content (inline embedding)
   * @param {Object} documentReference - Clean FHIR DocumentReference resource
   * @param {string} organizationId - Organization ID
   * @param {string} base64PdfData - Base64 encoded PDF data
   * @param {Object} reportData - Report generation data
   * @param {number} [pdfSize] - Optional PDF size in bytes (calculated if not provided)
   * @returns {Promise<Object>} Updated clean FHIR DocumentReference resource
   */
  async updateDocumentReferenceWithBase64Content(documentReference, organizationId, base64PdfData, reportData, pdfSize = null) {
    // Calculate PDF size if not provided
    const calculatedSize = pdfSize || Math.round((base64PdfData.length * 3) / 4);

    const updates = {
      content: [{
        attachment: {
          contentType: 'application/pdf',
          data: base64PdfData,
          title: `${reportData.reportType || 'Report'} - ${reportData.patient.name?.[0]?.family || 'Patient'}`,
          size: calculatedSize,
          creation: new Date().toISOString()
        }
      }]
    };

    // Update the record and return clean FHIR format
    const updatedRecord = await this.updateDocumentReference(
      documentReference.id,
      organizationId,
      documentReference.subject?.reference?.split('/')[1] || reportData.patient?.id,
      updates
    );

    return this._toFhirFormat(updatedRecord);
  }

  /**
   * Update existing DocumentReference
   * @param {number|string} id - DocumentReference ID
   * @param {string} organizationId - Organization ID
   * @param {string} patientId - Patient ID
   * @param {Object} updates - Fields to update
   * @returns {Promise<Object>} Updated DocumentReference
   */
  async updateDocumentReference(id, organizationId, patientId, updates) {
    const updateExpressions = [];
    const attributeNames = {};
    const attributeValues = {};

    // Build update expression
    Object.entries(updates).forEach(([key, value], index) => {
      const nameKey = `#attr${index}`;
      const valueKey = `:val${index}`;

      updateExpressions.push(`${nameKey} = ${valueKey}`);
      attributeNames[nameKey] = key;
      attributeValues[valueKey] = value;
    });

    // Always update the updatedAt timestamp
    const updatedAtKey = `#updatedAt`;
    const updatedAtValue = `:updatedAt`;
    updateExpressions.push(`${updatedAtKey} = ${updatedAtValue}`);
    attributeNames[updatedAtKey] = 'updatedAt';
    attributeValues[updatedAtValue] = new Date().toISOString();

    const result = await this.client.send(new UpdateCommand({
      TableName: this.tableName,
      Key: {
        PK: `DOC#${id}`,
        SK: `ORG#${organizationId}#PAT#${patientId}`
      },
      UpdateExpression: `SET ${updateExpressions.join(', ')}`,
      ExpressionAttributeNames: attributeNames,
      ExpressionAttributeValues: attributeValues,
      ReturnValues: 'ALL_NEW'
    }));

    return result.Attributes;
  }

  /**
   * Get DocumentReference by ID and return clean FHIR format
   * @param {number|string} id - DocumentReference ID
   * @param {string} organizationId - Organization ID
   * @param {string} patientId - Patient ID
   * @returns {Promise<Object|null>} Clean FHIR DocumentReference or null if not found
   */
  async getDocumentReference(id, organizationId, patientId) {
    try {
      const result = await this.client.send(new GetCommand({
        TableName: this.tableName,
        Key: {
          PK: `DOC#${id}`,
          SK: `ORG#${organizationId}#PAT#${patientId}`
        }
      }));

      return this._toFhirFormat(result.Item);
    } catch (error) {
      console.error('Error getting DocumentReference:', error);
      return null;
    }
  }

  /**
   * Get storage metadata for a DocumentReference (for debugging/audit purposes)
   * @param {number|string} id - DocumentReference ID
   * @param {string} organizationId - Organization ID
   * @param {string} patientId - Patient ID
   * @returns {Promise<Object|null>} Storage metadata or null if not found
   */
  async getStorageMetadata(id, organizationId, patientId) {
    try {
      const result = await this.client.send(new GetCommand({
        TableName: this.tableName,
        Key: {
          PK: `DOC#${id}`,
          SK: `ORG#${organizationId}#PAT#${patientId}`
        }
      }));

      return this._extractStorageMetadata(result.Item);
    } catch (error) {
      console.error('Error getting storage metadata:', error);
      return null;
    }
  }

  /**
   * Update DocumentReference with dual content (both S3 URL and base64)
   * Useful when maximum compatibility is needed
   * @param {Object} documentReference - Clean FHIR DocumentReference resource
   * @param {string} organizationId - Organization ID
   * @param {Object} uploadResult - S3 upload result with download URL
   * @param {string} base64PdfData - Base64 encoded PDF data
   * @param {Object} reportData - Report generation data
   * @param {number} [pdfSize] - Optional PDF size in bytes
   * @returns {Promise<Object>} Updated clean FHIR DocumentReference resource
   */
  async updateDocumentReferenceWithDualContent(documentReference, organizationId, uploadResult, base64PdfData, reportData, pdfSize = null) {
    const calculatedSize = pdfSize || uploadResult.size || Math.round((base64PdfData.length * 3) / 4);
    const title = `${reportData.reportType || 'Report'} - ${reportData.patient.name?.[0]?.family || 'Patient'}`;
    const now = new Date().toISOString();

    const updates = {
      content: [
        // S3 URL attachment
        {
          attachment: {
            contentType: 'application/pdf',
            url: uploadResult.downloadUrl,
            title: title,
            size: calculatedSize,
            creation: now
          }
        },
        // Base64 inline attachment
        {
          attachment: {
            contentType: 'application/pdf',
            data: base64PdfData,
            title: `${title} (Inline)`,
            size: calculatedSize,
            creation: now
          }
        }
      ]
    };

    const updatedRecord = await this.updateDocumentReference(
      documentReference.id,
      organizationId,
      documentReference.subject?.reference?.split('/')[1] || reportData.patient?.id,
      updates
    );

    return this._toFhirFormat(updatedRecord);
  }

  /**
   * Helper method to create base64 attachment object
   * @param {string} base64PdfData - Base64 encoded PDF data
   * @param {Object} reportData - Report generation data
   * @param {number} [pdfSize] - Optional PDF size in bytes
   * @param {string} [contentType] - Content type (default: 'application/pdf')
   * @returns {Object} FHIR attachment object
   */
  _createBase64Attachment(base64PdfData, reportData, pdfSize = null, contentType = 'application/pdf') {
    const calculatedSize = pdfSize || Math.round((base64PdfData.length * 3) / 4);

    return {
      attachment: {
        contentType,
        data: base64PdfData,
        title: `${reportData.reportType || 'Report'} - ${reportData.patient.name?.[0]?.family || 'Patient'}`,
        size: calculatedSize,
        creation: new Date().toISOString()
      }
    };
  }

  /**
   * Helper method to create S3 URL attachment object
   * @param {Object} uploadResult - S3 upload result with download URL
   * @param {Object} reportData - Report generation data
   * @param {string} [contentType] - Content type (default: 'application/pdf')
   * @returns {Object} FHIR attachment object
   */
  _createUrlAttachment(uploadResult, reportData, contentType = 'application/pdf') {
    return {
      attachment: {
        contentType,
        url: uploadResult.downloadUrl,
        title: `${reportData.reportType || 'Report'} - ${reportData.patient.name?.[0]?.family || 'Patient'}`,
        size: uploadResult.size,
        creation: new Date().toISOString()
      }
    };
  }

  /**
   * Get display name for report type
   */
  getDisplayName(reportType) {
    const displayNames = {
      'lab-results': 'Laboratory Results Report',
      'risk-assessment': 'Risk Assessment Report',
      'comprehensive': 'Comprehensive Medical Report',
      'sepsis-screening': 'Sepsis Screening Report',
      'report': 'Medical Report'
    };
    return displayNames[reportType] || 'Medical Report';
  }
}
