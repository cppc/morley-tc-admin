import PDFDocument from 'pdfkit';
import fs from 'fs';
import path from 'path';

/**
 * Design tokens matching Morley Medical branding
 */
const designTokens = {
  colors: {
    morleyGreen: '#2E7D32',
    riskHigh: '#D32F2F',
    riskMedium: '#FF9800',
    riskLow: '#4CAF50',
    text: {
      primary: '#212121',
      secondary: '#757575',
      muted: '#9E9E9E'
    },
    background: {
      white: '#FFFFFF',
      light: '#FAFAFA',
      table: '#F5F5F5'
    },
    abnormal: '#D32F2F'
  },
  fonts: {
    title: 16,
    heading: 12,
    body: 10,
    small: 9,
    tiny: 8
  },
  spacing: {
    xs: 4,
    sm: 8,
    md: 12,
    lg: 16,
    xl: 24
  }
};

/**
 * Standardize date formatting across the report
 * @param {string|Date} dateInput - Date string or Date object
 * @returns {string} Formatted date string (MM/DD/YYYY HH:MM)
 */
function formatStandardDate(dateInput) {
  if (!dateInput) return '';

  let date;
  if (typeof dateInput === 'string') {
    // Handle format like "12/15/24 09:00" by converting to full year
    if (dateInput.match(/^\d{1,2}\/\d{1,2}\/\d{2}\s+\d{1,2}:\d{2}$/)) {
      const [datePart, timePart] = dateInput.split(' ');
      const [month, day, year] = datePart.split('/');
      const fullYear = `20${year}`; // Assume 20xx for 2-digit years
      date = new Date(`${month}/${day}/${fullYear} ${timePart}:00`);
    } else {
      date = new Date(dateInput);
    }
  } else {
    date = dateInput;
  }

  if (isNaN(date.getTime())) return dateInput; // Return original if invalid

  return date.toLocaleDateString('en-US', {
    month: '2-digit', day: '2-digit', year: 'numeric'
  }) + ' ' + date.toLocaleTimeString('en-US', {
    hour: '2-digit', minute: '2-digit', hour12: false
  });
}

/**
 * Get Morley logo path from assets if available
 */
function getMorleyLogoPath() {
  try {
    // Try to load from Lambda layer assets
    const logoPath = '/opt/assets/figma/morley-logo.png';
    if (fs.existsSync(logoPath)) {
      return logoPath;
    }

    // Try local development path
    const localLogoPath = path.join(process.cwd(), 'lambda/assets/figma/morley-logo.png');
    if (fs.existsSync(localLogoPath)) {
      return localLogoPath;
    }

    // Try relative path
    const relativePath = './lambda/assets/figma/morley-logo.png';
    if (fs.existsSync(relativePath)) {
      return relativePath;
    }
  } catch (error) {
    console.warn('Could not find Morley logo:', error.message);
  }
  return null;
}

/**
 * Get risk level styling
 */
function getRiskStyling(riskLevel) {
  const level = riskLevel?.toUpperCase();
  switch (level) {
    case 'HIGH':
      return { color: designTokens.colors.riskHigh, bgColor: designTokens.colors.riskHigh };
    case 'MEDIUM':
    case 'MODERATE':
      return { color: designTokens.colors.riskMedium, bgColor: designTokens.colors.riskMedium };
    case 'LOW':
      return { color: designTokens.colors.riskLow, bgColor: designTokens.colors.riskLow };
    default:
      return { color: designTokens.colors.text.secondary, bgColor: designTokens.colors.text.secondary };
  }
}

/**
 * Add Morley Medical header with patient info and risk badge
 */
function addMorleyHeader(doc, reportData) {
  const pageWidth = doc.page.width;
  let yPos = 25;

  // Add Morley Medical logo (PNG) or fallback to compact text
  try {
    const logoPath = getMorleyLogoPath();
    if (logoPath) {
      console.log(`Using logo from: ${logoPath}`);
      doc.image(logoPath, 50, yPos, { width: 120, height: 32 });
      yPos += 40; // Reduced spacing after logo
    } else {
      throw new Error('Logo not found');
    }
  } catch (error) {
    console.warn('Using text logo fallback:', error.message);
    // More compact text logo
    doc.fontSize(16)
       .fillColor(designTokens.colors.morleyGreen)
       .font('Helvetica-Bold')
       .text('MORLEY', 50, yPos);

    doc.fontSize(14)
       .fillColor(designTokens.colors.text.primary)
       .font('Helvetica')
       .text('Medical', 120, yPos + 2);

    yPos += 35;
  }

  // Risk badge (top right) - improved styling with label
  const assessment = reportData.assessments?.[0] || { riskLevel: 'HIGH' }; // Default to HIGH for testing
  if (assessment?.riskLevel) {
    const riskStyling = getRiskStyling(assessment.riskLevel);
    const badgeWidth = 55;
    const badgeHeight = 18;
    const badgeX = pageWidth - badgeWidth - 50;
    const badgeY = 25; // Align with logo top position

    // Risk label above badge
    doc.fontSize(8)
       .fillColor(designTokens.colors.text.secondary)
       .font('Helvetica')
       .text('Risk Report', badgeX - 5, badgeY - 12, {
         width: badgeWidth + 10,
         align: 'center'
       });

    // Risk badge background - solid color
    doc.rect(badgeX, badgeY, badgeWidth, badgeHeight)
       .fill(riskStyling.bgColor);

    // Risk text - white text on colored background
    doc.fontSize(10)
       .fillColor('#FFFFFF')
       .font('Helvetica-Bold')
       .text(assessment.riskLevel.toUpperCase(), badgeX, badgeY + 5, {
         width: badgeWidth,
         align: 'center'
       });
  }

  yPos += 15; // Reduced space after logo/badge section

  // Add a separator line
  doc.strokeColor('#cccccc')
     .lineWidth(0.5)
     .moveTo(50, yPos)
     .lineTo(pageWidth - 50, yPos)
     .stroke();

  yPos += 10;

  // Patient information section - very compact, matching target layout
  const patient = reportData.patient;
  const patientName = patient?.name?.[0] ?
    `${patient.name[0].given?.join(' ') || ''} ${patient.name[0].family || ''}`.trim() : 'SMITH, JANE';

  doc.fontSize(7)
     .fillColor(designTokens.colors.text.primary)
     .font('Helvetica');

  // Left column patient info
  const leftColX = 50;
  const leftValX = 130;

  doc.font('Helvetica-Bold').text('Patient Name:', leftColX, yPos)
     .font('Helvetica').text(patientName, leftValX, yPos);
  yPos += 12;

  doc.font('Helvetica-Bold').text('Patient ID/MRN:', leftColX, yPos)
     .font('Helvetica').text(reportData.patient?.id || reportData.patientId || '', leftValX, yPos);
  yPos += 12;

  // Add Gender field
  const gender = patient?.gender ?
    (patient.gender === 'male' ? 'Male' : patient.gender === 'female' ? 'Female' : patient.gender) :
    'Not specified';
  doc.font('Helvetica-Bold').text('Gender:', leftColX, yPos)
     .font('Helvetica').text(gender, leftValX, yPos);

  // Right column info - align to right margin
  const rightColX = 300;
  const rightValX = 380; // Move closer to left, allowing text to extend to right margin
  yPos -= 36; // Reset to top line (adjusted for additional field)

  const dateStr = formatStandardDate(reportData.reportMeta?.generatedAt || new Date());

  doc.font('Helvetica-Bold').text('Date/Time of Assessment:', rightColX, yPos)
     .font('Helvetica').text(dateStr, rightValX, yPos);
  yPos += 12;

  doc.font('Helvetica-Bold').text('Assessment Name:', rightColX, yPos)
     .font('Helvetica').text(assessment?.type || 'Comprehensive Metabolic Panel + CBC', rightValX, yPos, {
       width: doc.page.width - rightValX - 50, // Extend to right margin
       ellipsis: true
     });
  yPos += 12;

  doc.font('Helvetica-Bold').text('Performer:', rightColX, yPos)
     .font('Helvetica').text('Morley Sepsis AI', rightValX, yPos);
  yPos += 12;

  doc.font('Helvetica-Bold').text('Providing Physician:', rightColX, yPos)
     .font('Helvetica').text(reportData.physician || 'Graiver', rightValX, yPos);

  yPos += 15;

  return yPos;
}

/**
 * Add lab results table with sections matching the example format
 */
function addLabResultsTable(doc, labResults, yPos) {
  const tableLeft = 50;
  const tableWidth = doc.page.width - 100;
  // Calculate column widths with better spacing for middle columns
  const totalAvailableWidth = tableWidth; // ~495px available
  const colWidths = [130, 50, 70, 50, 70]; // Better spacing: Test Name, Results, Ref Range, Units, Source
  const rowHeight = 14; // Slightly increased for readability

  let currentY = yPos;

  // Add a small spacing line before the table
  doc.strokeColor('#cccccc')
     .lineWidth(0.5)
     .moveTo(tableLeft, currentY)
     .lineTo(tableLeft + tableWidth, currentY)
     .stroke();

  currentY += 10;

  // Table headers
  doc.fontSize(8)
     .fillColor(designTokens.colors.text.primary)
     .font('Helvetica-Bold');

  let xPos = tableLeft;
  doc.text('Test Name', xPos, currentY);
  xPos += colWidths[0];
  doc.text('Results', xPos, currentY, {
    width: colWidths[1] - 3,
    align: 'right'
  });
  xPos += colWidths[1];
  doc.text('Reference Range', xPos, currentY);
  xPos += colWidths[2];
  doc.text('Units', xPos, currentY);
  xPos += colWidths[3];
  doc.text('Source', xPos, currentY);
  xPos += colWidths[4];
  doc.text('Date/Time', xPos, currentY, {
    width: tableLeft + tableWidth - xPos - 3,
    align: 'right'
  });

  currentY += 15;

  console.debug("Labs:", JSON.stringify(labResults));
  // Process lab results by sections
  if (labResults && Array.isArray(labResults)) {
    labResults.forEach((section, sectionIndex) => {
      if (section.sectionName) {
        // Section header with background
        doc.rect(tableLeft, currentY, tableWidth, rowHeight)
           .fill('#f0f0f0')
           .stroke('#cccccc', 0.5);

        doc.fontSize(8)
           .fillColor(designTokens.colors.text.primary)
           .font('Helvetica-Bold')
           .text(section.sectionName, tableLeft + 5, currentY + 2);
        currentY += rowHeight;
      }

      if (section.tests && Array.isArray(section.tests)) {
        section.tests.forEach((test, testIndex) => {
          // Alternate row backgrounds for readability
          const bgColor = testIndex % 2 === 0 ? '#ffffff' : '#fafafa';
          doc.rect(tableLeft, currentY, tableWidth, rowHeight)
             .fill(bgColor)
             .stroke('#cccccc', 0.3);

          // Test data
          doc.fontSize(8)
             .font('Helvetica');

          xPos = tableLeft + 3;

          // Test Name
          doc.fillColor(designTokens.colors.text.primary)
             .text(test.name || '', xPos, currentY + 3, {
               width: colWidths[0] - 3,
               height: rowHeight - 2,
               ellipsis: true
             });
          xPos += colWidths[0];

          // Results (highlight abnormal values in red, right-aligned)
          const resultColor = test.isAbnormal ? '#d32f2f' : designTokens.colors.text.primary;
          doc.fillColor(resultColor)
             .text(test.result || '', xPos, currentY + 3, {
               width: colWidths[1] - 3,
               height: rowHeight - 2,
               align: 'right'
             });
          xPos += colWidths[1];

          // Reference Range
          if (test.notes) console.debug("-----Notes:", test.notes);
          doc.fillColor(designTokens.colors.text.primary)
             .text(test.notes || '', xPos, currentY + 3, {
               width: colWidths[2] - 3,
               height: rowHeight - 2
             });
          xPos += colWidths[2];

          // Units
          doc.text(test.units || '', xPos, currentY + 3, {
               width: colWidths[3] - 3,
               height: rowHeight - 2
             });
          xPos += colWidths[3];

          // Source
          doc.text(test.source || '', xPos, currentY + 3, {
               width: colWidths[4] - 3,
               height: rowHeight - 2
             });
          xPos += colWidths[4];

          // Date/Time - right-aligned in remaining space with standardized format
          const formattedDateTime = test.dateTime ? formatStandardDate(test.dateTime) : '';
          doc.text(formattedDateTime, xPos, currentY + 3, {
               width: tableLeft + tableWidth - xPos - 3, // Use remaining space to table edge
               height: rowHeight - 2,
               align: 'right',
               ellipsis: true
             });

          currentY += rowHeight;
        });
      }

      // Space between sections
      if (sectionIndex < labResults.length - 1) {
        currentY += 4;
      }
    });
  }

  return currentY + 20;
}

/**
 * Add medical disclaimer footer matching example format
 */
function addMedicalFooter(doc, yPos) {
  const margins = 50;
  const pageHeight = doc.page.height;

  // Calculate how much space we need for a compact footer
  const footerHeight = 50; // Reduced footer space needed
  const availableSpace = pageHeight - yPos - 30; // Leave 30px bottom margin

  // Always try to fit footer on current page
  const footerStartY = Math.min(yPos + 20, pageHeight - footerHeight);

  // Separator line
  doc.strokeColor('#cccccc')
     .lineWidth(0.5)
     .moveTo(margins, footerStartY)
     .lineTo(doc.page.width - margins, footerStartY)
     .stroke();

  let currentY = footerStartY + 10;

  // Compact footer - essential information only
  doc.fontSize(7)
     .fillColor('#666666')
     .font('Helvetica');

  const disclaimers = [
    'This report contains confidential medical information. Distribution is restricted to authorized personnel only.',
    'Laboratory results should be interpreted in conjunction with clinical findings and other diagnostic information.',
    'Reference ranges are established for the general population and may not be appropriate for all patients.'
  ];

  disclaimers.forEach(line => {
    doc.text(line, margins, currentY, {
      width: doc.page.width - (margins * 2),
      align: 'left'
    });
    currentY += 8;
  });

  // Don't add extra content that creates new pages - footer is complete
}


/**
 * Generate medical lab report PDF
 * @param {Object} reportData - The report data object
 * @returns {Promise<Buffer>} - PDF buffer
 */
export async function generatePDFReport(reportData) {
  console.log('Generating medical lab report for patient:', reportData.patientId);

  // Log report data structure for debugging
  console.log('Report data structure:', {
    hasPatient: !!reportData.patient,
    hasAssessments: !!reportData.assessments,
    hasLabResults: !!reportData.labResults,
    labResultsSections: reportData.labResults?.length || 0,
    hasReportMeta: !!reportData.reportMeta
  });

  return new Promise((resolve, reject) => {
    try {
      // Create PDF document
      const doc = new PDFDocument({
        size: 'A4',
        margins: {
          top: 30,
          bottom: 80,
          left: 50,
          right: 50
        },
        info: {
          Title: `Medical Lab Report - ${reportData.patientId || 'Unknown'}`,
          Author: 'Morley Medical',
          Subject: 'Patient Lab Results',
          Keywords: 'medical, lab results, patient report, morley'
        }
      });

      console.log('PDF document created successfully');

      // Collect PDF data in chunks
      const chunks = [];
      doc.on('data', chunk => chunks.push(chunk));
      doc.on('end', () => {
        const pdfBuffer = Buffer.concat(chunks);
        console.log(`PDF generated successfully, size: ${pdfBuffer.length} bytes`);
        resolve(pdfBuffer);
      });
      doc.on('error', reject);

      // Add content to PDF
      let yPos = addMorleyHeader(doc, reportData);
      yPos = addLabResultsTable(doc, reportData.labResults || [], yPos);

      addMedicalFooter(doc, yPos);

      console.log('PDF content added successfully');

      // Finalize the PDF
      doc.end();

    } catch (error) {
      console.error('Error generating PDF:', error);
      reject(error);
    }
  });
}

export default generatePDFReport;
