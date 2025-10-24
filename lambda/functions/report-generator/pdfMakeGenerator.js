import PdfPrinter from 'pdfmake';
import { formatters } from '/opt/nodejs/lib/utils/dateTimeUtils.js';

// Configure fonts for PDFMake
const fonts = {
  Helvetica: {
    normal: 'Helvetica',
    bold: 'Helvetica-Bold',
    italics: 'Helvetica-Oblique',
    bolditalics: 'Helvetica-BoldOblique'
  }
};

// Create printer instance
const printer = new PdfPrinter(fonts);

// Load logo if available
let logoBuffer = null;
try {
  const {readFileSync} = await import('fs');
  logoBuffer = readFileSync('./morley-logo.png');
  console.log('Morley logo loaded successfully');
} catch (error) {
  console.warn('Logo not found, using text fallback');
}

// Design tokens matching the target medical report
const designTokens = {
  colors: {
    primary: '#2E7D32', // Morley green
    riskHigh: '#D32F2F',
    riskMedium: '#FF9800',
    riskLow: '#4CAF50',
    abnormal: '#D32F2F', // Red for abnormal values
    text: {
      primary: '#000000',
      secondary: '#666666',
      muted: '#999999'
    },
    background: {
      white: '#FFFFFF',
      light: '#F5F5F5',
      header: '#E0E0E0',
      alternateRow: '#FAFAFA'
    },
    borders: '#CCCCCC'
  },
  fonts: {
    title: 18,
    heading: 14,
    body: 12,
    small: 10
  }
};

/**
 * Get risk level styling
 */
function getRiskStyling(riskLevel) {
  const level = riskLevel?.toUpperCase();
  switch (level) {
    case 'HIGH':
      return {color: 'white', background: designTokens.colors.riskHigh};
    case 'MEDIUM':
    case 'MODERATE':
      return {color: 'white', background: designTokens.colors.riskMedium};
    case 'LOW':
      return {color: 'white', background: designTokens.colors.riskLow};
    default:
      return {color: 'white', background: designTokens.colors.text.secondary};
  }
}

// Date formatting functions now use centralized utilities
// formatReportDate -> formatters.report
// formatCompactDate -> formatters.compact  
// formatAssessmentDate -> formatters.assessment

/**
 * Create report header with logo and risk badge
 */
function createHeader(reportData) {
  if (!reportData.assessments?.[0]?.riskLevel) console.debug('------Defaulting risk', reportData.assessments);
  const riskLevel = reportData.assessments?.[0]?.riskLevel || 'LOW';
  const riskStyling = getRiskStyling(riskLevel);

  return [
    {
      columns: [
        {
          width: 200,
          stack: [
            {image: 'morleyLogo', width: 120, margin: [0, 5, 0, 0]}
          ]
        },
        {
          width: '*',
          text: ''
        },
        {
          width: 150,
          stack: [
            {text: 'Risk Result:', style: 'riskLabel', alignment: 'right', margin: [0, 0, 0, 8]},
            {
              table: {
                widths: ['*'],
                body: [[
                  {text: riskLevel.toUpperCase(), style: 'riskBadge', color: riskStyling.color}
                ]]
              },
              layout: {
                fillColor: () => riskStyling.background,
                defaultBorder: false,
                paddingLeft: () => 8,
                paddingRight: () => 8,
                paddingTop: () => 6,
                paddingBottom: () => 6
              },
              margin: [20, 0, 0, 0]
            }
          ]
        }
      ],
      margin: [0, 0, 0, 30]
    }
  ];
}

/**
 * Create patient information section with improved styling
 */
function createPatientInfo(reportData) {
  const patient = reportData.patient;
  const patientName = patient.name?.[0] ?
    `${patient.name[0].given?.join(' ') || ''} ${patient.name[0].family || ''}`.trim() :
    'Not Available';

  const birthDate = formatters.birthDate(patient.birthDate) || 'Not Available';

  const assessment = reportData.assessments?.[0];
  const assessmentDate = formatters.assessment(assessment?.timestamp) || 'Not Available';

  return [
    {
      table: {
        widths: [75, '*', 160, '*'],
        body: [
          [
            {text: 'Name', style: 'patientLabel'},
            {text: patientName, style: 'patientValue'},
            {text: 'Date/Time of Assessment', style: 'patientLabel'},
            {text: assessmentDate, style: 'patientValue'},
            // { text: assessmentDate, style: 'patientValue', alignment: 'right' },
          ],
          [
            {text: 'DOB', style: 'patientLabel'},
            {text: birthDate, style: 'patientValue'},
            {text: 'Assessed Condition or Reason', style: 'patientLabel'},
            {text: 'Sepsis Screening', style: 'patientValue'},
            // { text: 'Sepsis Screening', style: 'patientValue', alignment: 'right' },
          ],
          [
            {text: 'Patient ID/MRN', style: 'patientLabel'},
            {text: patient.id || 'Not Available', style: 'patientValue'},
            {text: 'Performer', style: 'patientLabel'},
            {text: 'Morley Sepsis AI', style: 'patientValue'},
            // { text: 'Morley Sepsis AI', style: 'patientValue', alignment: 'right' },
          ],
          [
            {text: 'Gender', style: 'patientLabel'},
            {text: patient.gender || 'Not Available', style: 'patientValue'},
            {text: 'Managing Organization', style: 'patientLabel'},
            {text: reportData.organizationInfo?.name || 'Not Available', style: 'patientValue'},
            // { text: 'Dr. Jay Chorakkunamuttiyil', style: 'patientValue', alignment: 'right' },
          ]
        ]
      },
      layout: {
        defaultBorder: false,
        paddingLeft: () => 0,
        paddingRight: () => 8,
        paddingTop: () => 2,
        paddingBottom: () => 2
      },
      margin: [0, 0, 0, 25]
    }
  ];
}

/**
 * Create lab results table
 */
function createLabResultsTable(labResults) {
  const content = [];

  // Table header
  const tableHeader = [
    {text: 'Test Name', style: 'tableHeader'},
    {text: 'Results', style: 'tableHeader'},
    {text: 'Abnormal', style: 'tableHeader'},
    {text: 'Units', style: 'tableHeader'},
    {text: 'Date/Time', style: 'tableHeader'}
  ];

  const tableBody = [tableHeader];

  // Process each lab section
  labResults.forEach(section => {
    // Section header row
    tableBody.push([
      {
        text: section.sectionName,
        style: 'sectionHeader',
        colSpan: 5,
        fillColor: designTokens.colors.background.header
      },
      {}, {}, {}, {}
    ]);

    // Add sample type if available
    if (section.description) {
      tableBody.push([
        {
          text: `Sample - ${section.description}`,
          style: 'sampleText',
          colSpan: 5,
          fillColor: designTokens.colors.background.header
        },
        {}, {}, {}, {}
      ]);
    }

    // Add test results
    section.tests.forEach(test => {
      const isAbnormal = test.isAbnormal;
      const resultStyle = isAbnormal ? 'abnormalResult' : 'normalResult';

      tableBody.push([
        {text: test.name, style: 'testName'},
        {text: test.result?.toString() || '', style: resultStyle},
        {text: test.notes || '', style: 'referenceRange'},
        {text: test.units || '', style: 'units'},
        {text: formatters.compact(test.dateTime) || '', style: 'dateTime'}
      ]);
    });
  });

  return [
    {
      table: {
        headerRows: 1,
        widths: [240, 50, 70, 50, 70],
        body: tableBody
      },
      layout: {
        fillColor: function (rowIndex, node, columnIndex) {
          // Header row - darker background
          if (rowIndex === 0) return designTokens.colors.background.header;

          // Section headers and sample descriptions already have fillColor set
          const cell = node.table.body[rowIndex][0];
          if (cell.fillColor) return cell.fillColor;

          // Odd/even row shading for data rows
          // Skip header row (0) and section headers when counting
          let dataRowCount = 0;
          for (let i = 1; i <= rowIndex; i++) {
            const checkCell = node.table.body[i][0];
            if (!checkCell.fillColor) {
              dataRowCount++;
            }
          }

          // Apply alternating colors to data rows only
          if (dataRowCount % 2 === 0) {
            return designTokens.colors.background.alternateRow;
          }

          return null;
        },
        hLineWidth: function (i, node) {
          return 0.5;
        },
        vLineWidth: function (i, node) {
          return 0.5;
        },
        hLineColor: function (i, node) {
          return designTokens.colors.borders;
        },
        vLineColor: function (i, node) {
          return designTokens.colors.borders;
        },
        paddingLeft: function (i, node) {
          return 4;
        },
        paddingRight: function (i, node) {
          return 4;
        },
        paddingTop: function (i, node) {
          return 3;
        },
        paddingBottom: function (i, node) {
          return 3;
        }
      }
    }
  ];
}

/**
 * Create footer disclaimer
 */
function createFooter() {
  return [
    {
      text: 'Values out of reference range should be confirmed (if clinically indicated) by repeating the test with a fresh sample. Low cell count or platelet count may be sample related; check specimen quality and EDTA sample for confirmation.',
      style: 'disclaimer',
      margin: [0, 20, 0, 0]
    }
  ];
}

export function getDocumentDefinition(reportData) {
  return {
    pageSize: 'A4',
    pageMargins: [40, 40, 40, 40],

    // Add logo image if available
    ...(logoBuffer ? {
      images: {
        morleyLogo: `data:image/png;base64,${logoBuffer.toString('base64')}`
      }
    } : {}),

    content: [
      ...createHeader(reportData),
      ...createPatientInfo(reportData),
      ...createLabResultsTable(reportData.labResults || []),
      ...createFooter()
    ],

    styles: {
      morleyTitle: {
        fontSize: 22,
        bold: true
      },
      morleySubtitle: {
        fontSize: 18,
        margin: [20, -3, 0, 0]
      },
      riskLabel: {
        fontSize: 12,
        color: designTokens.colors.text.secondary
      },
      riskBadge: {
        fontSize: 14,
        bold: true,
        alignment: 'center'
      },
      patientLabel: {
        fontSize: 10,
        color: designTokens.colors.text.secondary,
        bold: true,
        margin: [0, 1, 0, 1]
      },
      patientValue: {
        fontSize: 10,
        color: designTokens.colors.text.primary,
        margin: [0, 1, 0, 1]
      },
      tableHeader: {
        fontSize: 9,
        bold: true,
        fillColor: designTokens.colors.background.header,
        alignment: 'center'
      },
      sectionHeader: {
        fontSize: 10,
        bold: true,
        color: designTokens.colors.text.primary
      },
      sampleText: {
        fontSize: 8,
        italics: true,
        color: designTokens.colors.text.secondary
      },
      testName: {
        fontSize: 9,
        color: designTokens.colors.text.primary
      },
      normalResult: {
        fontSize: 9,
        alignment: 'right',
        color: designTokens.colors.text.primary
      },
      abnormalResult: {
        fontSize: 9,
        bold: true,
        alignment: 'right',
        color: designTokens.colors.abnormal
      },
      referenceRange: {
        fontSize: 8,
        alignment: 'center',
        color: designTokens.colors.text.secondary
      },
      units: {
        fontSize: 8,
        alignment: 'left',
        color: designTokens.colors.text.secondary
      },
      dateTime: {
        fontSize: 8,
        alignment: 'left',
        color: designTokens.colors.text.secondary
      },
      disclaimer: {
        fontSize: 10,
        color: designTokens.colors.text.muted,
        italics: true
      }
    },
    defaultStyle: {
      font: 'Helvetica'
    }
  };
}

/**
 * Generate PDF report as base64 string (existing function - now explicit)
 * @param {Object} reportData - Report data for PDF generation
 * @returns {Promise<string>} Base64 encoded PDF string
 */
export async function generatePDFReport(reportData) {
  const docDefinition = getDocumentDefinition(reportData);
  const pdfDoc = printer.createPdfKitDocument(docDefinition);

  console.log('Generating PDF as base64 string...');

  return new Promise((resolve, reject) => {
    try {
      const chunks = [];
      pdfDoc.on('data', chunk => chunks.push(chunk));
      pdfDoc.on('end', () => {
        const pdfBuffer = Buffer.concat(chunks);
        resolve(pdfBuffer.toString('base64'));
      });
      pdfDoc.on('error', reject);
      pdfDoc.end();
    } catch (error) {
      reject(error);
    }
  });
}

/**
 * Generate PDF report as base64 string (explicit method name)
 * @param {Object} reportData - Report data for PDF generation
 * @returns {Promise<string>} Base64 encoded PDF string
 */
export async function generatePDFReportAsBase64(reportData) {
  return await generatePDFReport(reportData);
}

/**
 * Generate PDF report as Buffer for S3 upload or binary operations
 * @param {Object} reportData - Report data for PDF generation
 * @returns {Promise<Buffer>} PDF as Buffer
 */
export async function generatePDFReportAsBuffer(reportData) {
  const docDefinition = getDocumentDefinition(reportData);
  const pdfDoc = printer.createPdfKitDocument(docDefinition);

  console.log('Generating PDF as buffer...');

  return new Promise((resolve, reject) => {
    try {
      const chunks = [];
      pdfDoc.on('data', chunk => chunks.push(chunk));
      pdfDoc.on('end', () => {
        const pdfBuffer = Buffer.concat(chunks);
        resolve(pdfBuffer);
      });
      pdfDoc.on('error', reject);
      pdfDoc.end();
    } catch (error) {
      reject(error);
    }
  });
}

/**
 * Generate PDF report in both base64 and buffer formats simultaneously
 * Efficient when both formats are needed
 * @param {Object} reportData - Report data for PDF generation
 * @returns {Promise<{base64: string, buffer: Buffer, size: number}>} Both formats with size info
 */
export async function generatePDFReportHybrid(reportData) {
  const docDefinition = getDocumentDefinition(reportData);
  const pdfDoc = printer.createPdfKitDocument(docDefinition);

  console.log('Generating PDF in hybrid format (base64 + buffer)...');

  return new Promise((resolve, reject) => {
    try {
      const chunks = [];
      pdfDoc.on('data', chunk => chunks.push(chunk));
      pdfDoc.on('end', () => {
        const bufferData = Buffer.concat(chunks);
        const base64Data = bufferData.toString('base64');
        resolve({
          base64: base64Data,
          buffer: bufferData,
          size: bufferData.length
        });
      });
      pdfDoc.on('error', reject);
      pdfDoc.end();
    } catch (error) {
      reject(error);
    }
  });
}

/**
 * Generate PDF with configurable output mode
 * @param {Object} reportData - Report data for PDF generation
 * @param {string} outputMode - 'BASE64', 'BUFFER', or 'HYBRID'
 * @returns {Promise<{mode: string, base64?: string, buffer?: Buffer, size: number}>} Configured output
 */
export async function generatePDFWithMode(reportData, outputMode = 'BASE64') {
  const mode = outputMode.toUpperCase();

  switch (mode) {
    case 'BUFFER':
      const bufferResult = await generatePDFReportAsBuffer(reportData);
      return {
        mode: 'BUFFER',
        buffer: bufferResult,
        size: bufferResult.length
      };

    case 'HYBRID':
      const hybridResult = await generatePDFReportHybrid(reportData);
      return {
        mode: 'HYBRID',
        base64: hybridResult.base64,
        buffer: hybridResult.buffer,
        size: hybridResult.size
      };

    case 'BASE64':
    default:
      const base64Result = await generatePDFReportAsBase64(reportData);
      const estimatedSize = Math.round((base64Result.length * 3) / 4); // Approximate decoded size
      return {
        mode: 'BASE64',
        base64: base64Result,
        size: estimatedSize
      };
  }
}
