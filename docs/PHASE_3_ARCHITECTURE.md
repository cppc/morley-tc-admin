# Phase 3: Lambda Function Refactoring - Modular Architecture Design

## Overview
Transform monolithic lambda functions into modular, single-purpose handlers with clear separation of concerns, improved maintainability, and better testability.

## Current State Analysis

### Patient Processor Issues:
- **535 lines** of mixed responsibilities
- Multiple unrelated exports in single file
- Tight coupling between data processing, assessment, and queueing
- Difficult to test individual components
- No clear separation between business logic and infrastructure

### Report Generator Issues:
- **770+ lines** of mixed responsibilities  
- PDF generation, S3 storage, and FHIR integration combined
- Multiple storage modes create complexity
- Hard to extend with new report types

## Proposed Modular Architecture

### 1. Patient Processing Functions

```
lambda/functions/patient-processing/
├── handlers/
│   ├── patient-sync-handler.js       # Main SQS handler for patient updates
│   ├── assessment-handler.js         # Assessment processing handler
│   └── resource-handler.js           # Resource retrieval and logging
├── services/
│   ├── patient-service.js            # Patient data operations
│   ├── assessment-service.js         # Assessment logic and ML integration
│   ├── queue-service.js              # SQS queue management
│   └── auth-service.js               # Authentication and authorization
├── validators/
│   ├── patient-validator.js          # Patient data validation
│   └── observation-validator.js      # Observation data validation
├── transformers/
│   ├── patient-transformer.js        # Patient data transformation
│   └── observation-transformer.js    # Observation mapping and enhancement
└── utils/
    ├── batch-processor.js            # Generic batch processing utility
    └── error-handler.js              # Error handling and recovery
```

### 2. Report Generation Functions

```
lambda/functions/report-generation/
├── handlers/
│   └── report-generation-handler.js  # Main SQS handler for report requests
├── services/
│   ├── report-service.js             # Report generation orchestration
│   ├── pdf-service.js                # PDF generation (PDFMake wrapper)
│   ├── storage-service.js            # S3 storage operations
│   └── fhir-service.js               # FHIR DocumentReference management
├── generators/
│   ├── risk-assessment-generator.js  # Risk assessment report generator
│   └── base-report-generator.js      # Base report template and common elements
├── templates/
│   ├── risk-assessment-template.js   # Risk assessment PDF template
│   └── report-components.js          # Reusable report components
└── utils/
    ├── format-helpers.js             # Date, number, medical formatting
    └── style-helpers.js              # Design tokens and styling utilities
```

### 3. Shared Infrastructure Functions

```
lambda/functions/shared-infrastructure/
├── handlers/
│   ├── authorizer-handler.js         # API Gateway authorizer
│   └── resource-logger-handler.js    # Generic resource logging
└── services/
    └── credential-service.js         # Secrets Manager integration
```

## Detailed Handler Design

### 1. Patient Sync Handler (patient-sync-handler.js)
**Purpose**: Process SQS messages containing patient updates
**Responsibilities**:
- Parse SQS batch messages
- Validate patient data
- Transform and enrich observations
- Update patient records
- Queue assessment requests
- Handle batch failures

```javascript
export const handler = async (event, context) => {
  const processor = new BatchProcessor();
  return await processor.processBatch(event.Records, processPatientUpdate);
};
```

### 2. Assessment Handler (assessment-handler.js)  
**Purpose**: Process assessment requests and generate risk scores
**Responsibilities**:
- Load patient assessment data
- Call ML classifier service
- Generate assessment results
- Queue report generation requests
- Update patient records with assessment

```javascript
export const handler = async (event, context) => {
  const assessmentService = new AssessmentService();
  return await assessmentService.processAssessmentBatch(event.Records);
};
```

### 3. Report Generation Handler (report-generation-handler.js)
**Purpose**: Generate PDF reports and handle storage/posting
**Responsibilities**:
- Parse report generation requests
- Generate PDF reports using templates
- Handle multiple storage modes (S3, Base64, Dual)
- Post DocumentReferences to FHIR API
- Audit report generation

```javascript
export const handler = async (event, context) => {
  const reportService = new ReportService();
  return await reportService.processReportBatch(event.Records);
};
```

## Key Design Principles

### 1. Single Responsibility
Each handler/service has one clear purpose and set of related responsibilities

### 2. Dependency Injection
Services accept dependencies through constructors for better testability

### 3. Error Isolation
Errors in one component don't cascade to unrelated functionality  

### 4. Interface Segregation
Clean interfaces between layers (handlers → services → repositories)

### 5. Configuration-Driven
Environment-specific behavior controlled through configuration

## Benefits of Modular Architecture

### Development Benefits:
- **Easier Testing**: Individual components can be tested in isolation
- **Faster Development**: Teams can work on different modules independently
- **Better Debugging**: Issues are isolated to specific functional areas
- **Code Reuse**: Services can be shared across multiple handlers

### Operational Benefits:
- **Selective Scaling**: Different functions can scale independently
- **Focused Monitoring**: Metrics and logs are component-specific
- **Gradual Deployment**: Individual modules can be deployed separately
- **Reduced Blast Radius**: Issues affect smaller functional areas

### Maintenance Benefits:
- **Clear Ownership**: Each module has clear responsibilities
- **Easier Refactoring**: Internal changes don't affect other modules
- **Better Documentation**: Smaller, focused modules are easier to document
- **Reduced Technical Debt**: Cleaner separation prevents code entanglement

## Migration Strategy

### Phase 3.1: Patient Processing Refactor
1. Extract core services from monolithic app.js
2. Create modular handlers with dependency injection
3. Update CDK constructs to point to new handlers
4. Validate functionality maintains compatibility

### Phase 3.2: Report Generation Refactor  
1. Break down report generation into service layers
2. Extract PDF generation into dedicated service
3. Create template-based report generators
4. Update CDK constructs and validate functionality

### Phase 3.3: Infrastructure Functions
1. Extract shared authentication and logging functions
2. Create reusable infrastructure handlers
3. Update CDK constructs for shared functions

## Success Criteria

### Functional Requirements:
- ✅ All existing lambda handlers continue to work identically
- ✅ SQS batch processing maintains same error handling behavior
- ✅ Assessment and report generation produce same outputs
- ✅ API Gateway integration continues to function

### Non-Functional Requirements:  
- ✅ Individual modules can be tested in isolation
- ✅ Services can be mocked for unit testing
- ✅ Code complexity is reduced and maintainability improved
- ✅ New functionality can be added without modifying existing modules

## Next Steps
1. Begin with patient processing refactor (highest complexity)
2. Create service extraction and dependency injection
3. Update CDK constructs to use new modular handlers
4. Validate all functionality through comprehensive testing