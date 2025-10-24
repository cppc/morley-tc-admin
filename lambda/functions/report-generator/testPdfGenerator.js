import { generatePDFReport } from './pdfGenerator.js';
import fs from 'fs';
import path from 'path';

// Sample medical lab report data matching the example format
const sampleReportData = {
  reportId: "190591479",
  patient: {
    id: "test-patient-001",
    name: [{
      given: ["John"],
      family: "Doe"
    }],
    birthDate: "1985-08-15",
    gender: "male"
  },
  assessments: [
    {
      assessmentId: "sepsis-screening-001",
      type: "Sepsis Screening", 
      riskLevel: "HIGH",
      riskScore: 0.89
    }
  ],
  physician: "Dr. Jane Thoroughcare",
  organizationInfo: {
    name: "Morley Medical"
  },
  reportType: "lab-results",
  reportMeta: {
    generatedAt: new Date().toISOString(),
    version: "2.0.0"
  },
  labResults: [
    {
      sectionName: "Complete Metabolic Panel (CMP)",
      tests: [
        {
          name: "Glucose - Glucose",
          result: "142",
          referenceRange: "135-144",
          units: "mmol/L",
          source: "Lab",
          dateTime: "Apr 7, 2025 at 9:34am",
          isAbnormal: false
        },
        {
          name: "Potassium",
          result: "4.0",
          referenceRange: "3.5-5.1",
          units: "mmol/L",
          source: "Lab",
          dateTime: "Apr 7, 2025 at 9:34am",
          isAbnormal: false
        },
        {
          name: "Glucose",
          result: "14",
          referenceRange: "70-99",
          units: "mg/dL",
          source: "Lab",
          dateTime: "Apr 7, 2025 at 9:34am",
          isAbnormal: false
        },
        {
          name: "BUN",
          result: "18",
          referenceRange: "7-20",
          units: "mg/dL",
          source: "Lab",
          dateTime: "Apr 7, 2025 at 9:34am",
          isAbnormal: false
        },
        {
          name: "Creatinine",
          result: "1.2",
          referenceRange: "0.74-1.35",
          units: "mg/dL",
          source: "Lab",
          dateTime: "Apr 7, 2025 at 9:34am",
          isAbnormal: false
        },
        {
          name: "Albumin",
          result: "4.4",
          referenceRange: "3.4-5.4",
          units: "g/dL",
          source: "Lab",
          dateTime: "Apr 7, 2025 at 9:34am",
          isAbnormal: false
        },
        {
          name: "Bilirubin",
          result: "0.9",
          referenceRange: "0.1-1.2",
          units: "mg/dL",
          source: "Lab",
          dateTime: "Apr 7, 2025 at 9:34am",
          isAbnormal: false
        }
      ]
    },
    {
      sectionName: "Complete Blood Count (CBC)",
      tests: [
        {
          name: "White Blood Count (WBC)",
          result: "7,472",
          referenceRange: "4.0-11.0",
          units: "10^3/μL",
          source: "Lab",
          dateTime: "Apr 7, 2025 at 9:34am",
          isAbnormal: false
        },
        {
          name: "RBC",
          result: "4.2/565",
          referenceRange: "150-450",
          units: "10^6/μL",
          source: "Lab",
          dateTime: "Apr 7, 2025 at 9:34am",
          isAbnormal: true
        },
        {
          name: "Hemoglobin",
          result: "13.4",
          referenceRange: "13.5-18",
          units: "g/dL",
          source: "Lab",
          dateTime: "Apr 7, 2025 at 9:34am",
          isAbnormal: true
        },
        {
          name: "Hematocrit",
          result: "40",
          referenceRange: "40-54",
          units: "%",
          source: "Lab",
          dateTime: "Apr 7, 2025 at 9:34am",
          isAbnormal: false
        }
      ]
    },
    {
      sectionName: "Vital Signs", 
      tests: [
        {
          name: "Diastolic Blood Pressure",
          result: "85",
          referenceRange: "90-120",
          units: "mmHG",
          source: "Device",
          dateTime: "Apr 7, 2025 at 9:34am",
          isAbnormal: false
        },
        {
          name: "Systolic Blood Pressure",
          result: "147",
          referenceRange: "60-80",
          units: "mmHG",
          source: "Device",
          dateTime: "Apr 7, 2025 at 9:34am",
          isAbnormal: true
        },
        {
          name: "Heart Rate",
          result: "95",
          referenceRange: "60-100",
          units: "bpm",
          source: "Device",
          dateTime: "Apr 7, 2025 at 9:34am",
          isAbnormal: false
        },
        {
          name: "Respiratory Rate",
          result: "11",
          referenceRange: "12-20",
          units: "Breaths",
          source: "Device",
          dateTime: "Apr 7, 2025 at 9:34am",
          isAbnormal: true
        }
      ]
    },
    {
      sectionName: "Lab Saturation",
      tests: [
        {
          name: "Age",
          result: "39",
          referenceRange: "0-120",
          units: "Years",
          source: "Lab",
          dateTime: "Apr 7, 2025 at 9:34am",
          isAbnormal: false
        }
      ]
    }
  ]
};

// Additional test data variations for medical lab reports
const testDataVariations = {
  singleSection: {
    ...sampleReportData,
    reportId: "single-section-test",
    labResults: [sampleReportData.labResults[0]] // Only CMP section
  },
  
  abnormalResults: {
    ...sampleReportData,
    reportId: "abnormal-results-test",
    assessments: [{
      type: "Critical Values Alert",
      riskLevel: "HIGH",
      riskScore: 0.95
    }],
    labResults: [
      {
        sectionName: "Critical Lab Values",
        tests: [
          {
            name: "Glucose",
            result: "450",
            referenceRange: "70-99",
            units: "mg/dL",
            source: "Lab",
            dateTime: "Apr 7, 2025 at 9:34am",
            isAbnormal: true
          },
          {
            name: "Creatinine",
            result: "5.2",
            referenceRange: "0.74-1.35",
            units: "mg/dL",
            source: "Lab",
            dateTime: "Apr 7, 2025 at 9:34am",
            isAbnormal: true
          },
          {
            name: "White Blood Count",
            result: "25,000",
            referenceRange: "4.0-11.0",
            units: "10^3/μL",
            source: "Lab",
            dateTime: "Apr 7, 2025 at 9:34am",
            isAbnormal: true
          }
        ]
      }
    ]
  },
  
  minimalData: {
    reportId: "minimal-test",
    patient: {
      id: "minimal-patient",
      name: [{given: ["Jane"], family: "Doe"}],
      birthDate: "1990-01-01"
    },
    assessments: [{
      type: "Basic Lab Review",
      riskLevel: "LOW",
      riskScore: 0.1
    }],
    physician: "Dr. Basic Test",
    organizationInfo: {
      name: "Basic Medical Clinic"
    },
    labResults: [
      {
        sectionName: "Basic Metabolic Panel",
        tests: [
          {
            name: "Glucose",
            result: "95",
            referenceRange: "70-99",
            units: "mg/dL",
            source: "Lab",
            dateTime: "Apr 7, 2025 at 10:00am",
            isAbnormal: false
          }
        ]
      }
    ]
  }
};

async function testPDFGeneration() {
  console.log('🚀 Starting medical lab report PDF generation tests...\n');
  
  // Test 1: Full medical lab report with multiple sections
  await generateAndSavePDF(sampleReportData, 'medical-lab-report.pdf');
  
  // Test 2: Single lab section report
  await generateAndSavePDF(testDataVariations.singleSection, 'single-section-report.pdf');
  
  // Test 3: Report with abnormal/critical values
  await generateAndSavePDF(testDataVariations.abnormalResults, 'abnormal-results-report.pdf');
  
  // Test 4: Minimal lab data
  await generateAndSavePDF(testDataVariations.minimalData, 'minimal-lab-report.pdf');
  
  console.log('\n✅ All medical lab report tests completed!');
  console.log('📁 Check the generated PDF files in the current directory');
  console.log('👩‍⚕️ Medical lab reports generated with Morley Medical format');
}

async function generateAndSavePDF(reportData, filename) {
  try {
    console.log(`📄 Generating ${filename}...`);
    const startTime = Date.now();
    
    const pdfBuffer = await generatePDFReport(reportData);
    
    const endTime = Date.now();
    const duration = endTime - startTime;
    
    // Save PDF to file
    fs.writeFileSync(filename, pdfBuffer);
    
    console.log(`✅ ${filename} generated successfully`);
    console.log(`   Size: ${pdfBuffer.length} bytes`);
    console.log(`   Duration: ${duration}ms`);
    console.log(`   Patient: ${reportData.patient.name?.[0]?.given?.[0]} ${reportData.patient.name?.[0]?.family}`);
    console.log(`   Lab Sections: ${reportData.labResults?.length || 0}\n`);
    
  } catch (error) {
    console.error(`❌ Failed to generate ${filename}:`, error.message);
  }
}

// Custom test function - you can call this with your own data
export async function testWithCustomData(reportData, filename = 'custom-report.pdf') {
  await generateAndSavePDF(reportData, filename);
}

// Run tests if this file is executed directly
if (import.meta.url === `file://${process.argv[1]}`) {
  testPDFGeneration().catch(console.error);
}

export { sampleReportData, testDataVariations };