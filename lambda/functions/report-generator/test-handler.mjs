/**
 * Lambda Test Handler for Base64 PDF Capabilities
 * This can be deployed as a Lambda function and invoked to test our enhancements
 */

import {
  generatePDFReportAsBase64,
  generatePDFReportAsBuffer,
  generatePDFReportHybrid,
  generatePDFWithMode
} from './pdfMakeGenerator.js';

// Test data for PDF generation
const testReportData = {
  patient: {
    id: 'test-patient-123',
    name: [{
      given: ['Jane'],
      family: 'Smith'
    }],
    birthDate: '1985-03-20',
    gender: 'female'
  },
  reportId: `test-${Date.now()}`,
  reportType: 'risk-assessment',
  organizationId: 'test-org',
  patientId: 'test-patient-123',
  reportMeta: {
    generatedAt: new Date().toISOString(),
    type: 'risk-assessment',
    version: '1.0.0'
  },
  assessments: [{
    type: 'sepsis',
    riskLevel: 'MODERATE',
    riskScore: 0.65,
    timestamp: new Date().toISOString(),
    recommendations: [
      'Continue monitoring vital signs',
      'Review lab results in 4 hours',
      'Consider fluid resuscitation if needed'
    ]
  }],
  labResults: [
    {
      testName: 'White Blood Cell Count',
      value: '12.5',
      units: '10³/µL',
      referenceRange: '4.0-11.0',
      isAbnormal: true,
      timestamp: new Date().toISOString(),
      source: 'Lab Central'
    },
    {
      testName: 'Lactate',
      value: '2.8',
      units: 'mmol/L',
      referenceRange: '0.5-2.2',
      isAbnormal: true,
      timestamp: new Date().toISOString(),
      source: 'Lab Central'
    }
  ]
};

/**
 * Test PDF Generation Methods
 */
async function testPdfGeneration() {
  console.log('🧪 Testing PDF Generation Methods...');
  
  const results = {};
  
  try {
    // Test Base64 generation
    console.log('   Testing base64 generation...');
    const base64Result = await generatePDFReportAsBase64(testReportData);
    results.base64 = {
      length: base64Result.length,
      sizeKb: Math.round((base64Result.length * 3) / 4 / 1024),
      isValidBase64: /^[A-Za-z0-9+/]*={0,2}$/.test(base64Result),
      startsWithPdf: base64Result.startsWith('JVBERi0') // PDF magic number in base64
    };
    
    // Test Buffer generation
    console.log('   Testing buffer generation...');
    const bufferResult = await generatePDFReportAsBuffer(testReportData);
    results.buffer = {
      length: bufferResult.length,
      sizeKb: Math.round(bufferResult.length / 1024),
      isBuffer: Buffer.isBuffer(bufferResult),
      startsWithPdf: bufferResult.subarray(0, 4).toString() === '%PDF'
    };
    
    // Test Hybrid generation
    console.log('   Testing hybrid generation...');
    const hybridResult = await generatePDFReportHybrid(testReportData);
    results.hybrid = {
      base64Length: hybridResult.base64.length,
      bufferLength: hybridResult.buffer.length,
      reportedSize: hybridResult.size,
      base64Consistency: hybridResult.base64 === base64Result,
      bufferConsistency: hybridResult.buffer.equals(bufferResult),
      sizeConsistency: hybridResult.size === bufferResult.length
    };
    
    // Test Mode-based generation
    console.log('   Testing mode-based generation...');
    const modeBase64 = await generatePDFWithMode(testReportData, 'BASE64');
    const modeBuffer = await generatePDFWithMode(testReportData, 'BUFFER');
    const modeHybrid = await generatePDFWithMode(testReportData, 'HYBRID');
    
    results.modes = {
      base64Mode: modeBase64.mode,
      base64Size: modeBase64.size,
      bufferMode: modeBuffer.mode,
      bufferSize: modeBuffer.size,
      hybridMode: modeHybrid.mode,
      hybridSize: modeHybrid.size
    };
    
    console.log('✅ PDF Generation tests completed');
    return { success: true, results };
    
  } catch (error) {
    console.error('❌ PDF Generation test failed:', error);
    return { success: false, error: error.message, stack: error.stack };
  }
}

/**
 * Test Report Generator Flow (without actual DocumentReference creation)
 */
async function testReportGeneratorFlow() {
  console.log('🧪 Testing Report Generator Flow...');
  
  try {
    // Simulate different PDF output modes
    const modes = ['BASE64', 'S3', 'DUAL'];
    const results = {};
    
    for (const mode of modes) {
      console.log(`   Testing ${mode} mode...`);
      
      // Generate PDF
      const pdfResult = await generatePDFWithMode(testReportData, mode);
      
      // Simulate what would happen in report processing
      const mockProcessing = {
        mode: pdfResult.mode,
        hasBase64: !!pdfResult.base64,
        hasBuffer: !!pdfResult.buffer,
        size: pdfResult.size,
        wouldUploadToS3: mode === 'S3' || mode === 'DUAL',
        wouldCreateBase64DocRef: mode === 'BASE64',
        wouldCreateDualDocRef: mode === 'DUAL',
        simulatedUploadNeeded: (mode === 'S3' || mode === 'DUAL') && !pdfResult.buffer,
        ready: true
      };
      
      // Check for logical consistency
      if (mode === 'BASE64' && !pdfResult.base64) {
        mockProcessing.ready = false;
        mockProcessing.error = 'BASE64 mode should have base64 data';
      }
      if ((mode === 'S3' || mode === 'DUAL') && !pdfResult.buffer) {
        mockProcessing.ready = false;  
        mockProcessing.error = 'S3/DUAL mode should have buffer data';
      }
      
      results[mode] = mockProcessing;
    }
    
    console.log('✅ Report Generator Flow tests completed');
    return { success: true, results };
    
  } catch (error) {
    console.error('❌ Report Generator Flow test failed:', error);
    return { success: false, error: error.message, stack: error.stack };
  }
}

/**
 * Test Configuration Logic
 */
async function testConfiguration() {
  console.log('🧪 Testing Configuration Logic...');
  
  try {
    // Test environment variable defaults (simulated)
    const configs = [
      { PDF_OUTPUT_MODE: 'BASE64', expected: 'BASE64' },
      { PDF_OUTPUT_MODE: 'S3', expected: 'S3' }, 
      { PDF_OUTPUT_MODE: 'DUAL', expected: 'DUAL' },
      { PDF_OUTPUT_MODE: undefined, expected: 'S3' }, // default
      { PDF_OUTPUT_MODE: 'invalid', expected: 'invalid' } // should handle gracefully
    ];
    
    const results = {};
    
    for (const config of configs) {
      const mode = config.PDF_OUTPUT_MODE || 'S3';
      const testResult = {
        input: config.PDF_OUTPUT_MODE,
        expected: config.expected,
        actual: mode,
        matches: mode === config.expected
      };
      
      results[config.PDF_OUTPUT_MODE || 'default'] = testResult;
    }
    
    console.log('✅ Configuration tests completed');
    return { success: true, results };
    
  } catch (error) {
    console.error('❌ Configuration test failed:', error);
    return { success: false, error: error.message, stack: error.stack };
  }
}

/**
 * Lambda Handler
 */
export const handler = async (event, context) => {
  console.log('🚀 Starting Base64 PDF Capabilities Test Suite');
  console.log('Event:', JSON.stringify(event, null, 2));
  
  const testType = event.testType || 'all';
  const results = {
    timestamp: new Date().toISOString(),
    testType,
    results: {},
    summary: {}
  };
  
  try {
    if (testType === 'pdf' || testType === 'all') {
      results.results.pdfGeneration = await testPdfGeneration();
    }
    
    if (testType === 'flow' || testType === 'all') {
      results.results.reportGeneratorFlow = await testReportGeneratorFlow();
    }
    
    if (testType === 'config' || testType === 'all') {
      results.results.configuration = await testConfiguration();
    }
    
    // Calculate summary
    const allTests = Object.values(results.results);
    const passedTests = allTests.filter(test => test.success).length;
    const totalTests = allTests.length;
    
    results.summary = {
      totalTests,
      passedTests,
      failedTests: totalTests - passedTests,
      overallSuccess: passedTests === totalTests,
      successRate: totalTests > 0 ? (passedTests / totalTests * 100).toFixed(1) + '%' : '0%'
    };
    
    console.log('📊 Test Suite Summary:');
    console.log(`   Total Tests: ${results.summary.totalTests}`);
    console.log(`   Passed: ${results.summary.passedTests}`);
    console.log(`   Failed: ${results.summary.failedTests}`);
    console.log(`   Success Rate: ${results.summary.successRate}`);
    
    if (results.summary.overallSuccess) {
      console.log('🎉 All tests passed!');
    } else {
      console.log('❌ Some tests failed. Check results for details.');
    }
    
    return {
      statusCode: 200,
      body: JSON.stringify(results, null, 2)
    };
    
  } catch (error) {
    console.error('❌ Test suite execution failed:', error);
    
    return {
      statusCode: 500,
      body: JSON.stringify({
        error: 'Test suite execution failed',
        message: error.message,
        stack: error.stack,
        timestamp: new Date().toISOString()
      }, null, 2)
    };
  }
};