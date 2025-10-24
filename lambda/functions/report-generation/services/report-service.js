/**
 * Report Service
 * Orchestrates report generation, PDF creation, and storage operations
 */

import { PdfService } from './pdf-service.js';
import { StorageService } from './storage-service.js';
import { FhirService } from './fhir-service.js';
import { getCurrentTimestamp } from '/opt/nodejs/lib/utils/dateTimeUtils.js';
import { logReportGenerationStart, logReportGenerationComplete, logReportGenerationError } from '/opt/nodejs/lib/audit-logger.js';

export class ReportService {
  constructor(options = {}) {
    this.pdfService = options.pdfService || new PdfService();
    this.storageService = options.storageService || new StorageService();
    this.fhirService = options.fhirService || new FhirService();
    this.enableAuditLogging = options.enableAuditLogging !== false;
    
    // Configuration from environment
    this.pdfOutputMode = process.env.PDF_OUTPUT_MODE || 'BASE64';
    this.alwaysStoreS3 = process.env.ALWAYS_STORE_S3 === 'true';
    this.enableFhirIntegration = process.env.ENABLE_FHIR_INTEGRATION === 'true';
  }

  /**
   * Process a report generation message
   * @param {string} messageBody - JSON string containing report data
   * @returns {Object} Report record with generation results
   */
  async processReportMessage(messageBody) {
    const reportData = JSON.parse(messageBody);

    // Validate required fields
    if (!reportData.reportId || !reportData.patient || !reportData.assessments) {
      throw new Error('Invalid message format: missing reportId, patient, or assessments');
    }

    // Ensure reportMeta exists with defaults
    if (!reportData.reportMeta) {
      reportData.reportMeta = {
        generatedAt: getCurrentTimestamp(),
        type: reportData.reportType || 'risk-assessment',
        version: '1.0.0'
      };
    }

    if (this.enableAuditLogging) {
      await this.logAuditEvent('REPORT_GENERATION_START', {
        reportId: reportData.reportId,
        patientId: reportData.patientId,
        reportType: reportData.reportType
      });
    }

    try {
      // Generate PDF with flexible output mode
      const pdfResult = await this.pdfService.generatePDFReportFlexible(reportData);
      
      if (this.enableAuditLogging) {
        await this.logAuditEvent('PDF_GENERATION_COMPLETE', {
          reportId: reportData.reportId,
          pdfSize: pdfResult.size,
          mode: pdfResult.mode
        });
      }

      let uploadResult = null;
      let documentReference = null;

      // Handle S3 upload based on mode or ALWAYS_STORE_S3 setting
      const shouldUploadToS3 = pdfResult.mode === 'S3' || pdfResult.mode === 'DUAL' || this.alwaysStoreS3;

      if (shouldUploadToS3) {
        if (!pdfResult.buffer) {
          throw new Error('Buffer required for S3 upload but not available');
        }

        uploadResult = await this.storageService.uploadReport(
          pdfResult.buffer, 
          reportData.reportId, 
          reportData.organizationId
        );
        
        if (this.enableAuditLogging) {
          await this.logAuditEvent('S3_UPLOAD_COMPLETE', {
            reportId: reportData.reportId,
            s3Key: uploadResult.reportKey,
            bucketName: uploadResult.bucket,
            mode: pdfResult.mode,
            alwaysStoreS3: this.alwaysStoreS3
          });
        }

        console.log(`PDF uploaded to S3 ${this.alwaysStoreS3 && pdfResult.mode === 'BASE64' ? '(forced by ALWAYS_STORE_S3)' : '(by mode)'}:`, uploadResult.reportKey);
      }

      // Create DocumentReference with flexible content
      documentReference = await this.fhirService.createDocumentReferenceFlexible(
        reportData, 
        pdfResult, 
        uploadResult
      );

      // Post to ThoroughCare API if enabled and DocumentReference created
      if (documentReference && this.enableFhirIntegration) {
        documentReference = await this.fhirService.postDocumentReferenceToFhirApi(documentReference);
      }

      // Log DocumentReference creation
      if (documentReference && this.enableAuditLogging) {
        await this.logAuditEvent('DOCUMENT_REFERENCE_CREATED', {
          reportId: reportData.reportId,
          documentReferenceId: documentReference.id,
          mode: pdfResult.mode,
          contentType: pdfResult.mode === 'BASE64' ? 'inline' : pdfResult.mode === 'DUAL' ? 'dual' : 's3-url',
          thoroughCarePosted: !!documentReference.thoroughCareResponse
        });
      }

      // Create final report record with enhanced metadata
      const reportRecord = {
        reportId: reportData.reportId,
        patientId: reportData.patient.id,
        organizationId: reportData.organizationId,
        reportType: reportData.reportType || 'risk-assessment',
        status: 'COMPLETED',
        generatedAt: new Date().toISOString(),
        documentReferenceId: documentReference?.id,
        pdfMode: pdfResult.mode,
        pdfSize: pdfResult.size,
        hasBase64Content: !!pdfResult.base64,
        hasS3Upload: !!uploadResult,
        ...(uploadResult || {})
      };

      if (this.enableAuditLogging) {
        await this.logAuditEvent('REPORT_GENERATION_COMPLETE', {
          reportId: reportData.reportId,
          status: 'SUCCESS'
        });
      }

      console.log(`Report generated successfully: ${reportData.reportId}`);
      return reportRecord;

    } catch (error) {
      if (this.enableAuditLogging) {
        await this.logAuditEvent('REPORT_GENERATION_ERROR', {
          reportId: reportData.reportId,
          error: error.message,
          stack: error.stack
        });
      }
      throw error;
    }
  }

  /**
   * Log audit events (abstracted for easier testing)
   */
  async logAuditEvent(eventType, eventData) {
    try {
      // This could be extracted to a separate audit service if needed
      switch (eventType) {
        case 'REPORT_GENERATION_START':
          await logReportGenerationStart(eventData);
          break;
        case 'REPORT_GENERATION_COMPLETE':
          await logReportGenerationComplete(eventData);
          break;
        case 'REPORT_GENERATION_ERROR':
          await logReportGenerationError(eventData);
          break;
        default:
          console.log(`Audit event: ${eventType}`, eventData);
      }
    } catch (error) {
      console.error('⚠️ Failed to log audit event:', error.message);
      // Don't throw - audit logging failures shouldn't break the main flow
    }
  }

  /**
   * Process multiple report messages in batch
   * @param {Array} messages - Array of SQS message bodies
   * @returns {Object} Results with successful and failed reports
   */
  async processReportBatch(messages) {
    const results = {
      successful: [],
      failed: []
    };

    for (const message of messages) {
      try {
        console.log(`Processing message: ${message.messageId}`);
        const reportRecord = await this.processReportMessage(message.body);
        results.successful.push(reportRecord);
      } catch (error) {
        console.error(`Failed to process message ${message.messageId}:`, error);
        results.failed.push({
          messageId: message.messageId,
          error: error.message,
          body: message.body
        });
      }
    }

    console.log(`Report generation batch complete. Successful: ${results.successful.length}, Failed: ${results.failed.length}`);
    return results;
  }
}

export default ReportService;