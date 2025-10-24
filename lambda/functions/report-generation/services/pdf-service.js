/**
 * PDF Service
 * Wrapper around existing PDF generation logic for easier testing and modularity
 */

import {
  generatePDFReport as generateReportPDF,
  generatePDFReportAsBase64,
  generatePDFReportAsBuffer,
  generatePDFReportHybrid,
  generatePDFWithMode
} from '../pdfMakeGenerator.js';

export class PdfService {
  constructor(options = {}) {
    this.maxBase64Size = options.maxBase64Size || parseInt(process.env.MAX_BASE64_SIZE) || 5242880;
    this.pdfOutputMode = options.pdfOutputMode || process.env.PDF_OUTPUT_MODE || 'BASE64';
  }

  /**
   * Generate PDF report with flexible output mode
   * Wraps the existing generatePDFWithMode function
   * @param {Object} reportData - Report data to generate PDF from
   * @returns {Object} PDF result with mode, size, and content
   */
  async generatePDFReportFlexible(reportData) {
    try {
      // Use the existing generatePDFWithMode function
      return await generatePDFWithMode(reportData, this.pdfOutputMode, {
        maxBase64Size: this.maxBase64Size
      });
    } catch (error) {
      console.error('❌ PDF generation failed:', error);
      throw new Error(`PDF generation failed: ${error.message}`);
    }
  }

  /**
   * Generate PDF as base64 string
   * @param {Object} reportData - Report data
   * @returns {Object} Result with base64 content
   */
  async generatePDFAsBase64(reportData) {
    try {
      return await generatePDFReportAsBase64(reportData);
    } catch (error) {
      console.error('❌ PDF base64 generation failed:', error);
      throw new Error(`PDF base64 generation failed: ${error.message}`);
    }
  }

  /**
   * Generate PDF as buffer
   * @param {Object} reportData - Report data
   * @returns {Object} Result with buffer content
   */
  async generatePDFAsBuffer(reportData) {
    try {
      return await generatePDFReportAsBuffer(reportData);
    } catch (error) {
      console.error('❌ PDF buffer generation failed:', error);
      throw new Error(`PDF buffer generation failed: ${error.message}`);
    }
  }

  /**
   * Generate PDF with hybrid output (both base64 and buffer)
   * @param {Object} reportData - Report data
   * @returns {Object} Result with both base64 and buffer content
   */
  async generatePDFHybrid(reportData) {
    try {
      return await generatePDFReportHybrid(reportData);
    } catch (error) {
      console.error('❌ PDF hybrid generation failed:', error);
      throw new Error(`PDF hybrid generation failed: ${error.message}`);
    }
  }
}

export default PdfService;