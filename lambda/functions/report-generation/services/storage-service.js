/**
 * Storage Service
 * Handles S3 upload operations for PDF reports
 */

import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { format } from 'date-fns';

export class StorageService {
  constructor(options = {}) {
    this.s3Client = options.s3Client || new S3Client({ region: process.env.AWS_REGION || 'us-east-1' });
    this.reportsBucket = options.reportsBucket || process.env.REPORTS_BUCKET_NAME;
  }

  /**
   * Upload report PDF to S3
   * @param {Buffer} pdfBuffer - PDF content as buffer
   * @param {string} reportId - Report ID for naming
   * @param {string} organizationId - Organization ID for folder structure
   * @returns {Object} Upload result with S3 details
   */
  async uploadReport(pdfBuffer, reportId, organizationId) {
    if (!this.reportsBucket) {
      throw new Error('REPORTS_BUCKET_NAME environment variable not configured');
    }

    try {
      const timestamp = format(new Date(), 'yyyy/MM/dd');
      const reportKey = `reports/${organizationId}/${timestamp}/${reportId}.pdf`;

      const uploadCommand = new PutObjectCommand({
        Bucket: this.reportsBucket,
        Key: reportKey,
        Body: pdfBuffer,
        ContentType: 'application/pdf',
        ServerSideEncryption: 'AES256',
        Metadata: {
          reportId: reportId,
          organizationId: organizationId,
          generatedAt: new Date().toISOString()
        }
      });

      const uploadResult = await this.s3Client.send(uploadCommand);

      console.log(`✅ PDF uploaded to S3: s3://${this.reportsBucket}/${reportKey}`);

      return {
        bucket: this.reportsBucket,
        reportKey: reportKey,
        s3Url: `s3://${this.reportsBucket}/${reportKey}`,
        httpsUrl: `https://${this.reportsBucket}.s3.amazonaws.com/${reportKey}`,
        etag: uploadResult.ETag,
        uploadTimestamp: new Date().toISOString()
      };

    } catch (error) {
      console.error('❌ S3 upload failed:', error);
      throw new Error(`S3 upload failed: ${error.message}`);
    }
  }

  /**
   * Generate S3 object URL for a report
   * @param {string} reportId - Report ID
   * @param {string} organizationId - Organization ID
   * @param {Date} timestamp - Report timestamp (optional, defaults to today)
   * @returns {string} S3 URL for the report
   */
  generateReportUrl(reportId, organizationId, timestamp = new Date()) {
    if (!this.reportsBucket) {
      throw new Error('REPORTS_BUCKET_NAME environment variable not configured');
    }

    const datePath = format(timestamp, 'yyyy/MM/dd');
    const reportKey = `reports/${organizationId}/${datePath}/${reportId}.pdf`;
    return `https://${this.reportsBucket}.s3.amazonaws.com/${reportKey}`;
  }

  /**
   * Check if reports bucket is configured
   * @returns {boolean} Whether bucket is configured
   */
  isConfigured() {
    return !!this.reportsBucket;
  }
}

export default StorageService;