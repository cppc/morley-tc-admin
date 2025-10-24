/**
 * DocumentReference Service
 * Manages FHIR DocumentReference resources with auto-incrementing IDs
 * Stores references to PDF reports generated for patients
 */

import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand, GetCommand, QueryCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';

export class DocumentReferenceService {
  constructor(tableName, region = 'us-east-1') {
    this.tableName = tableName;
    this.client = DynamoDBDocumentClient.from(
      new DynamoDBClient({ region }),
      {
        marshallOptions: {
          removeUndefinedValues: true
        }
      }
    );

    // Counter key for auto-incrementing IDs
    this.counterKey = { PK: 'COUNTER', SK: 'DOCUMENT_REFERENCE_ID' };
  }

  /**
   * Get next available ID for DocumentReference
   * @returns {Promise<number>} Next available ID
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
   * @returns {Promise<Object>} Created DocumentReference with generated ID
   */
  async createDocumentReference(organizationId, patientId, documentReferenceData = {}) {
    const id = await this.getNextId();
    const now = new Date().toISOString();

    const documentReference = {
      resourceType: 'DocumentReference',
      id: id.toString(),
      status: 'current',
      type: {
        coding: [{
          system: 'http://loinc.org',
          code: '34117-2',
          display: 'History and physical note'
        }]
      },
      subject: {
        reference: `Patient/${patientId}`
      },
      date: now,
      content: [],
      ...documentReferenceData,

      // Storage metadata
      PK: `DOC#${id}`,
      SK: `ORG#${organizationId}#PAT#${patientId}`,
      organizationId,
      patientId,
      createdAt: now,
      updatedAt: now
    };

    await this.client.send(new PutCommand({
      TableName: this.tableName,
      Item: documentReference
    }));

    return documentReference;
  }

  /**
   * Get DocumentReference by ID
   * @param {number|string} id - DocumentReference ID
   * @param {string} organizationId - Organization ID
   * @param {string} patientId - Patient ID
   * @returns {Promise<Object|null>} DocumentReference or null if not found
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

      return result.Item || null;
    } catch (error) {
      console.error('Error getting DocumentReference:', error);
      return null;
    }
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
   * List DocumentReferences for an organization and patient
   * @param {string} organizationId - Organization ID
   * @param {string} patientId - Optional patient ID for filtering
   * @param {Object} options - Query options (limit, startKey, etc.)
   * @returns {Promise<Object>} Query results with items and pagination
   */
  async listDocumentReferences(organizationId, patientId = null, options = {}) {
    const queryParams = {
      TableName: this.tableName,
      IndexName: 'GSI1',
      KeyConditionExpression: 'organizationId = :orgId',
      ExpressionAttributeValues: {
        ':orgId': organizationId
      }
    };

    // If patientId is provided, add it to the query
    if (patientId) {
      queryParams.KeyConditionExpression += ' AND patientId = :patId';
      queryParams.ExpressionAttributeValues[':patId'] = patientId;
    }

    // Add query options
    if (options.limit) {
      queryParams.Limit = options.limit;
    }
    if (options.startKey) {
      queryParams.ExclusiveStartKey = options.startKey;
    }

    const result = await this.client.send(new QueryCommand(queryParams));

    return {
      items: result.Items || [],
      lastKey: result.LastEvaluatedKey,
      count: result.Count
    };
  }

  /**
   * List DocumentReferences for a specific patient (across all organizations)
   * @param {string} patientId - Patient ID
   * @param {Object} options - Query options
   * @returns {Promise<Object>} Query results
   */
  async listDocumentReferencesByPatient(patientId, options = {}) {
    const queryParams = {
      TableName: this.tableName,
      IndexName: 'GSI2',
      KeyConditionExpression: 'patientId = :patId',
      ExpressionAttributeValues: {
        ':patId': patientId
      },
      ScanIndexForward: false // Latest first
    };

    if (options.limit) {
      queryParams.Limit = options.limit;
    }
    if (options.startKey) {
      queryParams.ExclusiveStartKey = options.startKey;
    }

    const result = await this.client.send(new QueryCommand(queryParams));

    return {
      items: result.Items || [],
      lastKey: result.LastEvaluatedKey,
      count: result.Count
    };
  }

  /**
   * Create an initialized DocumentReference template for report generation
   * This is the main method the report generator will use
   * @param {string} organizationId - Organization ID
   * @param {string} patientId - Patient ID
   * @param {string} reportType - Type of report (e.g., 'lab-results', 'risk-assessment')
   * @param {Object} additionalData - Additional FHIR DocumentReference fields
   * @returns {Promise<Object>} Initialized DocumentReference with ID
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
      ...additionalData
    });
  }

  /**
   * Get display name for report type
   * @param {string} reportType - Report type code
   * @returns {string} Human-readable display name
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
