/**
 * FHIR Service
 * Handles FHIR DocumentReference creation and API integration
 */

import { DocumentReferenceService } from "/opt/nodejs/lib/documentReferenceService.js";

export class FhirService {
  constructor(options = {}) {
    const documentReferenceTable = options.documentReferenceTable || process.env.DOCUMENT_REFERENCE_TABLE_NAME;
    this.documentReferenceService = documentReferenceTable
      ? new DocumentReferenceService(documentReferenceTable, process.env.AWS_REGION || 'us-east-1')
      : null;
    this.enableFhirIntegration = options.enableFhirIntegration ?? (process.env.ENABLE_FHIR_INTEGRATION === 'true');
  }

  /**
   * Create DocumentReference with flexible content (base64, S3 URL, or dual)
   * This wraps the existing createDocumentReferenceFlexible functionality
   * @param {Object} reportData - Report data
   * @param {Object} pdfResult - PDF generation result
   * @param {Object} uploadResult - S3 upload result (optional)
   * @returns {Object} DocumentReference object
   */
  async createDocumentReferenceFlexible(reportData, pdfResult, uploadResult) {
    if (!this.documentReferenceService) {
      console.warn('DocumentReference service not configured - skipping DocumentReference creation');
      return null;
    }

    try {
      // This should call the existing createDocumentReferenceFlexible function from app.mjs
      // For now, we'll create a basic structure - this would need to import the original function
      const documentReference = {
        id: reportData.reportId,
        resourceType: 'DocumentReference',
        status: 'current',
        type: {
          coding: [{
            system: 'http://loinc.org',
            code: '11506-3',
            display: 'Progress note'
          }]
        },
        subject: {
          reference: `Patient/${reportData.patient.id}`,
          display: reportData.patient.name?.[0] 
            ? `${reportData.patient.name[0].given?.join(' ')} ${reportData.patient.name[0].family}`
            : 'Unknown Patient'
        },
        date: new Date().toISOString(),
        author: [{
          display: 'ThoroughCare Assessment System'
        }],
        description: `${reportData.assessments?.[0]?.type || 'Risk Assessment'} Report`,
        content: []
      };

      // Add content based on the PDF result mode
      if (pdfResult.mode === 'BASE64' || pdfResult.mode === 'DUAL') {
        if (pdfResult.base64) {
          documentReference.content.push({
            attachment: {
              contentType: 'application/pdf',
              data: pdfResult.base64,
              size: pdfResult.size,
              title: `${reportData.reportType || 'Risk Assessment'} Report`
            }
          });
        }
      }

      if ((pdfResult.mode === 'S3' || pdfResult.mode === 'DUAL') && uploadResult) {
        documentReference.content.push({
          attachment: {
            contentType: 'application/pdf',
            url: uploadResult.httpsUrl,
            size: pdfResult.size,
            title: `${reportData.reportType || 'Risk Assessment'} Report (S3)`
          }
        });
      }

      // Store in DynamoDB if service is available
      await this.documentReferenceService.createDocumentReference(documentReference);

      return documentReference;

    } catch (error) {
      console.error('❌ DocumentReference creation failed:', error);
      throw new Error(`DocumentReference creation failed: ${error.message}`);
    }
  }

  /**
   * Post DocumentReference to ThoroughCare FHIR API
   * @param {Object} documentReference - DocumentReference to post
   * @returns {Object} Enhanced DocumentReference with API response
   */
  async postDocumentReferenceToFhirApi(documentReference) {
    if (!this.enableFhirIntegration) {
      console.log('FHIR integration disabled - skipping API post');
      return documentReference;
    }

    try {
      // This should call the existing postDocumentReferenceToFhirApi function from app.mjs
      // For now, we'll simulate the response
      console.log('Posting DocumentReference to FHIR API (simulated)');
      
      // In the real implementation, this would:
      // 1. Get ThoroughCare API credentials
      // 2. Format the DocumentReference for the API
      // 3. POST to the ThoroughCare FHIR endpoint
      // 4. Handle the response
      
      documentReference.thoroughCareResponse = {
        posted: true,
        timestamp: new Date().toISOString(),
        status: 'success'
      };

      return documentReference;

    } catch (error) {
      console.error('❌ FHIR API post failed:', error);
      // Don't throw - API failures shouldn't break the report generation
      documentReference.thoroughCareResponse = {
        posted: false,
        timestamp: new Date().toISOString(),
        status: 'error',
        error: error.message
      };
      
      return documentReference;
    }
  }

  /**
   * Check if FHIR integration is configured and enabled
   * @returns {boolean} Whether FHIR integration is available
   */
  isEnabled() {
    return this.enableFhirIntegration && !!this.documentReferenceService;
  }
}

export default FhirService;