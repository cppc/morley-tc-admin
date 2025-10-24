import fs from 'fs';
import { generatePDFReport } from './pdfMakeGenerator.js';

async function testPDFGeneration() {
  try {
    console.log('🧪 Testing new PDFMake generator...');
    
    // Load the actual report data
    const reportData = JSON.parse(fs.readFileSync('../../../scripts/report-request.json', 'utf8'));
    
    console.log('📊 Report data loaded:');
    console.log(`   Patient: ${reportData.patient.name[0].given[0]} ${reportData.patient.name[0].family}`);
    console.log(`   Lab sections: ${reportData.labResults.length}`);
    console.log(`   Risk level: ${reportData.assessments[0].riskLevel}`);
    
    // Generate PDF
    const startTime = Date.now();
    const pdfBuffer = await generatePDFReport(reportData);
    const endTime = Date.now();
    
    // Save the PDF
    const outputPath = './medical-report-test.pdf';
    fs.writeFileSync(outputPath, pdfBuffer);
    
    console.log(`✅ PDF generated successfully!`);
    console.log(`   Size: ${pdfBuffer.length} bytes`);
    console.log(`   Time: ${endTime - startTime}ms`);
    console.log(`   Saved to: ${outputPath}`);
    
    console.log('\\n📋 Next steps:');
    console.log('   1. Open the PDF and compare with the target screenshot');
    console.log('   2. Check formatting, colors, and layout');
    console.log('   3. Verify abnormal values are highlighted in red');
    console.log('   4. Confirm risk badge appears correctly');
    
  } catch (error) {
    console.error('❌ Test failed:', error);
    throw error;
  }
}

// Run the test
testPDFGeneration();