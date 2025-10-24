/**
 * Report Generator Lambda Function
 * Version 4.1 - Enhanced PDFMake implementation with flexible storage modes
 *
 * FEATURES:
 * - Medical report PDF generation using PDFMake
 * - Multiple storage modes: S3, Base64, or Dual
 * - ThoroughCare FHIR API integration with format compatibility
 * - Automatic S3 storage option (ALWAYS_STORE_S3) for dual benefits
 * - DocumentReference creation and management
 * - Comprehensive audit logging
 *
 * STORAGE MODES:
 * - BASE64: Posts DocumentReference with inline base64 PDF content
 * - S3: Uploads PDF to S3, posts DocumentReference with S3 URL
 * - DUAL: Both S3 upload and base64 content in DocumentReference
 * - ALWAYS_S3: When enabled, forces S3 storage regardless of posting mode
 *
 * THOROUGHCARE API COMPATIBILITY:
 * - Base64 content: Simplified structure without attachment wrapper
 * - S3 URL content: Standard FHIR attachment structure
 * - Automatic format conversion for API compatibility
 *
 * Database independent except for audit logging
 */

import {format} from 'date-fns';
import {S3Client, PutObjectCommand, GetObjectCommand} from '@aws-sdk/client-s3';
import {getSignedUrl} from '@aws-sdk/s3-request-presigner';
import {readFileSync} from 'fs';
import {
  generatePDFReport as generateReportPDF,
  generatePDFReportAsBase64,
  generatePDFReportAsBuffer,
  generatePDFReportHybrid,
  generatePDFWithMode
} from './pdfMakeGenerator.js';
import * as pd from "/opt/nodejs/lib/patient-data.js";
import {DocumentReferenceService} from "/opt/nodejs/lib/documentReferenceService.js";
import {GetSecretValueCommand, SecretsManagerClient} from "@aws-sdk/client-secrets-manager";

// Initialize S3 client
const s3Client = new S3Client({region: process.env.AWS_REGION || 'us-east-1'});
const REPORTS_BUCKET = process.env.REPORTS_BUCKET_NAME;
const smClient = new SecretsManagerClient({});

// Configuration constants
const PDF_OUTPUT_MODE = process.env.PDF_OUTPUT_MODE || 'BASE64'; // S3, BASE64, or DUAL
const ALWAYS_STORE_S3 = process.env.ALWAYS_STORE_S3 === 'true'; // Store in S3 regardless of POST format
const MAX_BASE64_SIZE = parseInt(process.env.MAX_BASE64_SIZE) || 5242880; // 5MB default
const ENABLE_FHIR_INTEGRATION = process.env.ENABLE_FHIR_INTEGRATION === 'true';

// Initialize DocumentReference service
const DOCUMENT_REFERENCE_TABLE = process.env.DOCUMENT_REFERENCE_TABLE_NAME;
const documentReferenceService = DOCUMENT_REFERENCE_TABLE ?
  new DocumentReferenceService(DOCUMENT_REFERENCE_TABLE, process.env.AWS_REGION || 'us-east-1') :
  null;

console.log('Report generator configuration:', {
  pdfOutputMode: PDF_OUTPUT_MODE,
  alwaysStoreS3: ALWAYS_STORE_S3,
  maxBase64Size: MAX_BASE64_SIZE,
  fhirIntegration: ENABLE_FHIR_INTEGRATION,
  reportsBucket: REPORTS_BUCKET ? 'configured' : 'not configured',
  documentReferenceService: documentReferenceService ? 'enabled' : 'disabled'
});

// Load design tokens for consistent styling
let designTokens;
try {
  // Try to load from Lambda layer first
  designTokens = JSON.parse(readFileSync('/opt/nodejs/assets/design-tokens.json', 'utf8'));
} catch (error) {
  // Fallback for local development
  try {
    designTokens = JSON.parse(readFileSync('lambda/assets/design-tokens.json', 'utf8'));
  } catch (fallbackError) {
    console.warn('Could not load design tokens, using defaults');
    // Fallback design tokens for medical reports
    designTokens = {
      colors: {
        primary: '#1B5E20',
        secondary: '#4CAF50',
        text: {primary: '#212121', secondary: '#757575', disabled: '#BDBDBD'},
        background: {white: '#FFFFFF', light: '#FAFAFA'},
        risk: {high: '#D32F2F', medium: '#FF9800', low: '#4CAF50'},
        border: '#CCCCCC'
      },
      fonts: {
        title: 18,
        heading: 14,
        body: 11,
        caption: 10
      },
      spacing: {
        xs: 4, sm: 8, md: 16, lg: 24, xl: 32
      }
    };
  }
}

console.log('Loaded design tokens:', {
  primaryColor: designTokens.colors?.primary,
  riskColors: designTokens.colors?.risk
});

// Helper functions for medical report styling
function getRiskLevelColor(riskLevel) {
  const level = riskLevel?.toLowerCase();
  switch (level) {
    case 'high':
      return designTokens.colors.risk?.high || '#D32F2F';
    case 'medium':
      return designTokens.colors.risk?.medium || '#FF9800';
    case 'low':
      return designTokens.colors.risk?.low || '#4CAF50';
    default:
      return designTokens.colors.text?.secondary || '#757575';
  }
}

import { formatters, getCurrentTimestamp } from '/opt/nodejs/lib/utils/dateTimeUtils.js';

// PDFKit helper functions for medical report layout
function addReportHeader(doc, reportData) {
  const {patient, organizationInfo, reportMeta} = reportData;

  // Title and organization
  doc.fontSize(designTokens.fonts.title)
    .fillColor(designTokens.colors.primary)
    .text('MORLEY MEDICAL', 50, 50)
    .fontSize(designTokens.fonts.heading)
    .fillColor(designTokens.colors.text.primary)
    .text('Risk Assessment Report', 50, 75);

  // Report date using centralized formatting
  const reportDate = formatters.report(reportMeta?.generatedAt || getCurrentTimestamp());
  doc.fontSize(designTokens.fonts.body)
    .fillColor(designTokens.colors.text.secondary)
    .text(`Generated: ${reportDate}`, 400, 55, {align: 'right'});

  // Risk level badge (top right)
  if (reportData.assessments && reportData.assessments.length > 0) {
    const highestRisk = reportData.assessments[0];
    const riskColor = getRiskLevelColor(highestRisk.riskLevel);

    doc.rect(400, 75, 120, 25)
      .fillAndStroke(riskColor, riskColor)
      .fontSize(designTokens.fonts.caption)
      .fillColor('#FFFFFF')
      .text(`${highestRisk.riskLevel} RISK`, 405, 83, {width: 110, align: 'center'});
  }

  // Divider line
  doc.strokeColor(designTokens.colors.border)
    .lineWidth(1)
    .moveTo(50, 120)
    .lineTo(550, 120)
    .stroke();

  return 140; // Return next Y position
}

function addPatientInfo(doc, patient, yPosition) {
  // Patient information section
  doc.fontSize(designTokens.fonts.heading)
    .fillColor(designTokens.colors.primary)
    .text('Patient Information', 50, yPosition);

  yPosition += 25;

  // Patient details in a box
  doc.rect(50, yPosition, 500, 80)
    .fillAndStroke(designTokens.colors.background.light, designTokens.colors.border);

  const patientName = `${patient.name?.[0]?.given?.join(' ') || ''} ${patient.name?.[0]?.family || ''}`.trim();
  const birthDate = formatters.birthDate(patient.birthDate) || 'N/A';

  doc.fontSize(designTokens.fonts.body)
    .fillColor(designTokens.colors.text.primary)
    .text(`Name: ${patientName}`, 60, yPosition + 15)
    .text(`Patient ID: ${patient.id}`, 60, yPosition + 35)
    .text(`Date of Birth: ${birthDate}`, 60, yPosition + 55)
    .text(`Gender: ${patient.gender || 'N/A'}`, 300, yPosition + 55);

  return yPosition + 100; // Return next Y position
}

function addAssessmentsTable(doc, assessments, yPosition) {
  // Assessment results section
  doc.fontSize(designTokens.fonts.heading)
    .fillColor(designTokens.colors.primary)
    .text('Assessment Results', 50, yPosition);

  yPosition += 30;

  assessments.forEach((assessment, index) => {
    const riskColor = getRiskLevelColor(assessment.riskLevel);

    // Assessment header
    doc.fontSize(designTokens.fonts.body + 1)
      .fillColor(designTokens.colors.text.primary)
      .text(`${assessment.type.toUpperCase()} Risk Assessment`, 50, yPosition);

    yPosition += 20;

    // Risk indicator box
    doc.rect(50, yPosition, 500, 40)
      .fillAndStroke(riskColor + '20', riskColor) // Light background with colored border
      .fontSize(designTokens.fonts.body)
      .fillColor(riskColor)
      .text(`${assessment.riskLevel} RISK`, 60, yPosition + 8)
      .fillColor(designTokens.colors.text.primary)
      .text(`Risk Score: ${(assessment.riskScore * 100).toFixed(1)}%`, 60, yPosition + 23);

    yPosition += 50;

    // Recommendations
    if (assessment.recommendations && assessment.recommendations.length > 0) {
      doc.fontSize(designTokens.fonts.body)
        .fillColor(designTokens.colors.primary)
        .text('Clinical Recommendations:', 70, yPosition);

      yPosition += 18;

      assessment.recommendations.forEach((rec) => {
        doc.fontSize(designTokens.fonts.caption + 1)
          .fillColor(designTokens.colors.text.secondary)
          .text(`• ${rec}`, 80, yPosition);
        yPosition += 15;
      });
    }

    yPosition += 20; // Space between assessments
  });

  return yPosition;
}

function addFooter(doc, organizationInfo) {
  const pageHeight = doc.page.height;
  doc.fontSize(designTokens.fonts.caption)
    .fillColor(designTokens.colors.text.secondary)
    .text(`This report was generated by ${organizationInfo?.name || 'Morley PRIMO System'} • Confidential Patient Information`,
      50, pageHeight - 50, {width: 500, align: 'center'});
}

/**
 * Generate PDF report with configurable output mode and enhanced storage logic
 *
 * STORAGE LOGIC:
 * - BASE64 mode: Generates base64 content, optionally includes buffer if ALWAYS_STORE_S3=true
 * - S3 mode: Generates buffer for S3 upload only
 * - DUAL mode: Generates both base64 and buffer efficiently in single pass
 *
 * ALWAYS_STORE_S3 ENHANCEMENT:
 * When ALWAYS_STORE_S3=true and mode=BASE64, automatically generates buffer
 * for S3 upload while maintaining base64 content for API posting
 *
 * @param {Object} reportData - Report data for PDF generation
 * @param {string} [outputMode] - Output mode: 'S3', 'BASE64', 'DUAL' (overrides env var)
 * @returns {Promise<{mode: string, base64?: string, buffer?: Buffer, size: number}>}
 */
async function generatePDFReportFlexible(reportData, outputMode = null) {
  let mode = (outputMode || PDF_OUTPUT_MODE).toUpperCase();

  console.log(`Generating PDF in ${mode} mode${ALWAYS_STORE_S3 && mode === 'BASE64' ? ' with S3 buffer (ALWAYS_STORE_S3=true)' : ''}...`);
  // if (mode === 'NONE' && ALWAYS_STORE_S3) { mode = 'S3'}
  switch (mode) {
    case 'BASE64':
      // If ALWAYS_STORE_S3 is enabled, generate both base64 and buffer for S3 upload
      if (ALWAYS_STORE_S3) {
        const hybridData = await generatePDFReportHybrid(reportData);
        console.log(`Base64 PDF with S3 buffer generated: ${hybridData.base64.length} chars, buffer=${hybridData.buffer.length} bytes`);
        return {
          mode: 'BASE64',
          base64: hybridData.base64,
          buffer: hybridData.buffer, // Include buffer for S3 upload
          size: hybridData.size
        };
      } else {
        const base64Data = await generatePDFReportAsBase64(reportData);
        const estimatedSize = Math.round((base64Data.length * 3) / 4);

        console.log(`Base64 PDF generated: ${base64Data.length} chars, ~${Math.round(estimatedSize/1024)} KB`);
        return {
          mode: 'BASE64',
          base64: base64Data,
          size: estimatedSize
        };
      }

    case 'DUAL':
      const hybridData = await generatePDFReportHybrid(reportData);
      console.log(`Dual PDF generated: base64=${hybridData.base64.length} chars, buffer=${hybridData.buffer.length} bytes`);
      return {
        mode: 'DUAL',
        base64: hybridData.base64,
        buffer: hybridData.buffer,
        size: hybridData.size
      };
    case 'NONE':
    case 'S3':
    default:
      if (mode === 'NONE' && !ALWAYS_STORE_S3) { break; }
      const bufferData = await generatePDFReportAsBuffer(reportData);
      console.log(`Buffer PDF generated: ${bufferData.length} bytes, ~${Math.round(bufferData.length/1024)} KB`);
      return {
        mode,
        buffer: bufferData,
        size: bufferData.length
      };
  }
}

/**
 * Generate PDF report using PDFMake generator (legacy compatibility)
 * @deprecated Use generatePDFReportFlexible instead
 */
async function generatePDFReport(reportData) {
  const result = await generatePDFReportFlexible(reportData, 'S3');
  return result.buffer;
}

/**
 * Upload PDF to S3 and return signed URL
 */
async function uploadReport(pdfBuffer, reportId, organizationId) {
  if (!REPORTS_BUCKET) {
    throw new Error('REPORTS_BUCKET_NAME environment variable not set');
  }

  const timestamp = new Date().toISOString().replace(/:/g, '-').split('.')[0];
  const finalKey = `reports/${organizationId || 'default'}/${timestamp}-${reportId}.pdf`;

  try {
    console.log(`Uploading ${pdfBuffer.length} bytes to s3://${REPORTS_BUCKET}/${finalKey}`);

    const putCommand = new PutObjectCommand({
      Bucket: REPORTS_BUCKET,
      Key: finalKey,
      Body: pdfBuffer,
      ContentType: 'application/pdf',
      ContentDisposition: `attachment; filename="${reportId}.pdf"`,
      Metadata: {
        reportId,
        organizationId: organizationId || 'default',
        uploadedAt: getCurrentTimestamp()
      }
    });

    await s3Client.send(putCommand);

    // Generate presigned URL
    const getCommand = new GetObjectCommand({
      Bucket: REPORTS_BUCKET,
      Key: finalKey
    });

    const signedUrl = await getSignedUrl(s3Client, getCommand, {
      expiresIn: 24 * 60 * 60 // 24 hours
    });

    console.log(`Report uploaded successfully: ${finalKey}`);

    return {
      reportKey: finalKey,
      downloadUrl: signedUrl,
      size: pdfBuffer.length,
      bucket: REPORTS_BUCKET,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
    };
  } catch (error) {
    console.error('S3 upload failed:', error);
    throw new Error(`Failed to upload report to S3: ${error.message}`);
  }
}

const authHeader = tok => `Bearer ${tok}`;

const {SECRET_ID} = process.env;

const fetchUrlParameter = async () => {
  let result = null;
  try {
    const command = new GetSecretValueCommand({SecretId: SECRET_ID})
    const response = await smClient.send(command);
    if (response.SecretString) {
      const credentials = JSON.parse(response.SecretString);
      result = credentials.url;
    }
  } catch (error) {
    if (error.name !== 'ResourceNotFoundException') {
      throw error;
    }
  }
  return result;
}

/**
 * Create and store DocumentReference with flexible content support
 * Supports S3 URLs, base64 content, or both
 * @param {Object} reportData - Report generation data
 * @param {Object} pdfResult - PDF generation result from generatePDFReportFlexible
 * @param {Object} [uploadResult] - S3 upload result (required for S3 and DUAL modes)
 * @returns {Promise<Object|null>} Created DocumentReference or null if failed
 */
async function createDocumentReferenceFlexible(reportData, pdfResult, uploadResult = null) {
  if (!documentReferenceService) {
    console.warn('DocumentReference service not available, skipping creation');
    return null;
  }

  console.debug("Creating DocumentReference:", {reportData: reportData.reportId, mode: pdfResult.mode});
  let documentReference = null;

  try {
    const reportType = reportData.reportType || 'risk-assessment';
    const organizationId = reportData.organizationId || 'default';
    const patientId = reportData.patientId || reportData.patient?.id;

    console.log(`Creating DocumentReference for patient ${patientId}, org ${organizationId}, type ${reportType}, mode ${pdfResult.mode}`);

    switch (pdfResult.mode) {
      case 'NONE':
        break;
      case 'BASE64':
        // Create DocumentReference with base64 content in one step
        documentReference = await documentReferenceService.createDocumentReferenceWithBase64Content(
          organizationId,
          patientId,
          pdfResult.base64,
          reportData,
          reportType,
          pdfResult.size
        );
        console.log(`Base64 DocumentReference created with ID: ${documentReference.id}`);
        break;

      case 'DUAL':
        if (!uploadResult) {
          throw new Error('Upload result required for DUAL mode');
        }
        // Initialize DocumentReference first
        documentReference = await documentReferenceService.initializeDocumentReference(
          organizationId,
          patientId,
          reportType
        );
        // Update with dual content (both S3 URL and base64)
        documentReference = await documentReferenceService.updateDocumentReferenceWithDualContent(
          documentReference,
          organizationId,
          uploadResult,
          pdfResult.base64,
          reportData,
          pdfResult.size
        );
        console.log(`Dual content DocumentReference created with ID: ${documentReference.id}`);
        break;

      case 'S3':
      default:
        if (!uploadResult) {
          throw new Error('Upload result required for S3 mode');
        }
        // Initialize DocumentReference first
        documentReference = await documentReferenceService.initializeDocumentReference(
          organizationId,
          patientId,
          reportType
        );
        // Update with S3 URL content
        documentReference = await documentReferenceService.updateDocumentReferenceContent(
          documentReference,
          organizationId,
          uploadResult,
          reportData
        );
        console.log(`S3 URL DocumentReference created with ID: ${documentReference.id}`);
        break;
    }

    console.debug('Clean FHIR DocumentReference:', documentReference);
    return documentReference;

  } catch (error) {
    console.error('Failed to create local DocumentReference:', error);
    return null; // Continue without DocumentReference if service fails
  }
}

/**
 * Post DocumentReference to ThoroughCare FHIR API
 * @param {Object} documentReference - Clean FHIR DocumentReference
 * @returns {Promise<Object>} DocumentReference with ThoroughCare response or original if failed
 */
/**
 * Convert DocumentReference to ThoroughCare API format
 *
 * THOROUGHCARE FORMAT DIFFERENCES:
 * - Base64 content: Uses simplified structure { contentType, data } without attachment wrapper
 * - S3 URL content: Uses standard FHIR attachment structure { attachment: { contentType, url, ... } }
 * - Date format: Converts ISO datetime to date-only format
 * - Type coding: Uses 'document-types' system with 'Other' code
 * - Removes category and display fields for compatibility
 *
 * @param {Object} documentReference - Standard FHIR DocumentReference
 * @returns {Object} ThoroughCare-compatible DocumentReference
 */
function convertToThoroughCareFormat(documentReference) {
  const tcFormat = {
    ...documentReference,
    // Fix date format - use date only, not datetime
    date: formatters.fhirApi(documentReference.date || getCurrentTimestamp())
  };

  // Fix type coding system and code for ThoroughCare compatibility
  if (tcFormat.type && tcFormat.type.coding && tcFormat.type.coding[0]) {
    tcFormat.type.coding[0].system = 'document-types';
    tcFormat.type.coding[0].code = 'Health Risk Assessment'; // ThoroughCare expects 'Other'
    delete tcFormat.type.coding[0].display; // Remove display field
  }

  // Fix content structure - ThoroughCare expects different formats for base64 vs URL
  if (tcFormat.content && Array.isArray(tcFormat.content) && tcFormat.content[0]) {
    const attachment = tcFormat.content[0].attachment;
    if (attachment) {
      if (attachment.data) {
        // For base64: ThoroughCare expects simplified structure without attachment wrapper
        // Only contentType and data fields
        tcFormat.content = {
          contentType: attachment.contentType,
          data: attachment.data
        };
        console.log('Converted to ThoroughCare base64 format (no attachment wrapper)');
      } else if (attachment.url) {
        // For URL: ThoroughCare expects content.attachment structure
        tcFormat.content = {
          attachment: {
            contentType: attachment.contentType,
            url: attachment.url,
            ...(attachment.title && { title: attachment.title }),
            ...(attachment.size && { size: attachment.size }),
            ...(attachment.creation && { creation: attachment.creation })
          }
        };
        console.log('Converted to ThoroughCare URL format (with attachment wrapper)');
      }
    }
  }

  // Remove category (but keep description as it's in the working example)
  delete tcFormat.category;

  // Ensure ID is a string for ThoroughCare compatibility
  if (tcFormat.id && typeof tcFormat.id !== 'string') {
    tcFormat.id = tcFormat.id.toString();
  }

  return tcFormat;
}

async function postDocumentReferenceToFhirApi(documentReference) {
  const THOROUGHCARE_API_URL = await fetchUrlParameter();

  if (!THOROUGHCARE_API_URL || !ENABLE_FHIR_INTEGRATION || !documentReference) {
    if (!THOROUGHCARE_API_URL || !ENABLE_FHIR_INTEGRATION) {
      console.warn('FHIR integration disabled or ThoroughCare API URL not configured, skipping API post');
    }
    return documentReference;
  }

  try {
    const axios = (await import('axios')).default;
    const tok = await pd.authorizer();

    console.log('✅ Successfully obtained FHIR authorization token');
    console.log('Posting DocumentReference to ThoroughCare API...');

    // Convert to ThoroughCare-compatible format
    const tcDocumentReference = convertToThoroughCareFormat(documentReference);
    console.debug("DocumentReference payload:", JSON.stringify(tcDocumentReference, null, 2));

    const response = await axios.post(`${THOROUGHCARE_API_URL}/DocumentReference`, tcDocumentReference, {
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'Authorization': `Bearer ${tok.access_token}`
      }
    });
    console.log('DocumentReference posted to ThoroughCare API successfully:', response.data.id);
    return {...documentReference, thoroughCareResponse: response.data};

  } catch (error) {
    console.error('Failed to post DocumentReference to ThoroughCare API:', error.message);
    return documentReference; // Return local DocumentReference even if ThoroughCare POST fails
  }
}

/**
 * Legacy DocumentReference creation function (S3 URL only)
 * @deprecated Use createDocumentReferenceFlexible instead
 */
async function createDocumentReference(reportData, uploadResult) {
  const pdfResult = { mode: 'S3', buffer: null, size: uploadResult?.size };
  const documentReference = await createDocumentReferenceFlexible(reportData, pdfResult, uploadResult);
  return await postDocumentReferenceToFhirApi(documentReference);
}

/**
 * Log audit event to DynamoDB audit table
 */
async function logAuditEvent(eventType, details) {
  const AUDIT_LOG_TABLE_NAME = process.env.AUDIT_LOG_TABLE_NAME;

  if (!AUDIT_LOG_TABLE_NAME) {
    console.warn('AUDIT_LOG_TABLE_NAME not configured, skipping audit logging');
    return;
  }

  try {
    const {DynamoDBClient} = await import('@aws-sdk/client-dynamodb');
    const {DynamoDBDocumentClient, PutCommand} = await import('@aws-sdk/lib-dynamodb');

    const client = new DynamoDBClient({region: process.env.AWS_REGION});
    const docClient = DynamoDBDocumentClient.from(client, {
      marshallOptions: {
        removeUndefinedValues: true
      }
    });

    const now = getCurrentTimestamp();
    const auditRecord = {
      PK: `${now.split('T')[0]}#${eventType}`, // Align with common audit logger format
      SK: `${now}#${Math.random().toString(36).substring(2, 9)}`, // Align with common audit logger format
      timestamp: now,
      eventType,
      service: 'report-generator',
      details,
      ttl: Math.floor(Date.now() / 1000) + (90 * 24 * 60 * 60) // 90 days
    };

    await docClient.send(new PutCommand({
      TableName: AUDIT_LOG_TABLE_NAME,
      Item: auditRecord
    }));

    console.log(`Audit event logged: ${eventType}`);
  } catch (error) {
    console.error('Failed to log audit event:', error);
    // Don't throw - audit logging failure shouldn't stop report generation
  }
}

/**
 * Process individual report generation message
 */
async function processReportMessage(messageBody) {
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

  await logAuditEvent('REPORT_GENERATION_START', {
    reportId: reportData.reportId,
    patientId: reportData.patientId,
    reportType: reportData.reportType
  });

  try {
    // Generate PDF with flexible output mode
    const pdfResult = await generatePDFReportFlexible(reportData);
    await logAuditEvent('PDF_GENERATION_COMPLETE', {
      reportId: reportData.reportId,
      pdfSize: pdfResult.size,
      mode: pdfResult.mode
    });

    let uploadResult = null;
    let documentReference = null;

    // Handle S3 upload based on mode or ALWAYS_STORE_S3 setting
    const shouldUploadToS3 = pdfResult.mode === 'S3' || pdfResult.mode === 'DUAL' || ALWAYS_STORE_S3;

    if (shouldUploadToS3) {
      if (!pdfResult.buffer) {
        throw new Error('Buffer required for S3 upload but not available');
      }

      uploadResult = await uploadReport(pdfResult.buffer, reportData.reportId, reportData.organizationId);
      await logAuditEvent('S3_UPLOAD_COMPLETE', {
        reportId: reportData.reportId,
        s3Key: uploadResult.reportKey,
        bucketName: uploadResult.bucket,
        mode: pdfResult.mode,
        alwaysStoreS3: ALWAYS_STORE_S3
      });

      console.log(`PDF uploaded to S3 ${ALWAYS_STORE_S3 && pdfResult.mode === 'BASE64' ? '(forced by ALWAYS_STORE_S3)' : '(by mode)'}:`, uploadResult.reportKey);
    }

    // Create DocumentReference with flexible content
    documentReference = await createDocumentReferenceFlexible(reportData, pdfResult, uploadResult);

    // Post to ThoroughCare API if enabled and DocumentReference created
    if (documentReference) {
      documentReference = await postDocumentReferenceToFhirApi(documentReference);
    }
    // Log DocumentReference creation
    if (documentReference) {
      await logAuditEvent('DOCUMENT_REFERENCE_CREATED', {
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

    await logAuditEvent('REPORT_GENERATION_COMPLETE', {
      reportId: reportData.reportId,
      status: 'SUCCESS'
    });

    console.log(`Report generated successfully: ${reportData.reportId}`);
    return reportRecord;

  } catch (error) {
    await logAuditEvent('REPORT_GENERATION_ERROR', {
      reportId: reportData.reportId,
      error: error.message,
      stack: error.stack
    });
    throw error;
  }
}

/**
 * Main Lambda Handler for SQS Messages
 * Updated: 2025-10-01T23:15:00Z
 */
export const handler = async (event, context) => {
  console.log('Report Generator received SQS event:', JSON.stringify(event, null, 2));

  const results = {
    successful: [],
    failed: []
  };

  // Process each SQS message
  for (const record of event.Records) {
    try {
      console.log(`Processing message: ${record.messageId}`);
      const reportRecord = await processReportMessage(record.body);
      results.successful.push(reportRecord);
    } catch (error) {
      console.error(`Failed to process message ${record.messageId}:`, error);
      results.failed.push({
        messageId: record.messageId,
        error: error.message,
        body: record.body
      });
    }
  }

  console.log(`Report generation batch complete. Successful: ${results.successful.length}, Failed: ${results.failed.length}`);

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
};
