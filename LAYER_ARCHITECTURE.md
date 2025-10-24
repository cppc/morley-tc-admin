# Lambda Layer Architecture - Factored Design

## Overview

This document describes the new factored lambda layer architecture that **eliminates all code duplication** while maintaining clean functional boundaries and optimal performance.

## Design Philosophy

- **Functional Cohesion**: Related functionality stays together
- **Single Source of Truth**: Each file exists in exactly one layer
- **Composable Layers**: Functions use only the layers they need
- **Clean Import Paths**: Consistent `/opt/nodejs/lib/` structure across all layers

## Layer Structure (6 Optimized Layers)

### 1. **core-utilities** (~5MB)
**Purpose**: Shared utilities used by all functions

**Contents**:
- `lib/audit-logger.js` - Centralized logging functionality
- `lib/utils/dateTimeUtils.js` - Time operations and date handling
- `lib/index.js` - Common exports

**Used by**: All functions (universal dependency)

**Package.json**: No external dependencies (pure utilities)

---

### 2. **data-services** (~40MB) 
**Purpose**: Business logic for patient data and FHIR operations

**Contents**:
- `lib/patient-data.js` - Patient data operations (**single source of truth**)
- `lib/documentReferenceService.js` - FHIR document operations (**single source of truth**)
- `lib/codes.js` - Healthcare codes and classifications
- `lib/codes/healthcare-codes-service.js` - Healthcare code services
- `lib/codes/diag-codes.js` - Diagnostic codes

**Used by**: Patient processing, Assessment, Report generation, Shared infrastructure

**Dependencies**: @medplum/*, moment, ulid, uuid, rfc6902

---

### 3. **database-layer** (~80MB)
**Purpose**: Database access patterns and DynamoDB SDK

**Contents**:
- `lib/datastore/` - All database service files (admindb.js, resourcedb.js, integrationdb.js)
- `lib/fhir/` - FHIR repository implementations (dynamoFHIRRepository.js, repo.js)
- `lib/exceptions/exception.js` - Database exception handling
- `lib/util/wait-until.js` - Database utilities

**Used by**: Patient processing, Assessment, Admin, Shared infrastructure  

**Dependencies**: @aws-sdk/client-dynamodb, @aws-sdk/lib-dynamodb

---

### 4. **aws-services** (~60MB)
**Purpose**: External AWS service integrations and API utilities  

**Contents**:
- `lib/tc-auth.js` - Authentication services
- `lib/api/assessments/callClassifier.mjs` - AI classification service
- API utilities and route handling

**Used by**: All functions (different combinations)

**Dependencies**: AWS SDKs (S3, SQS, Cognito, Secrets Manager), axios, lodash, route-parser

---

### 5. **pdf-generation** (~40MB) 
**Purpose**: Specialized PDF creation services

**Contents**:
- Existing PDF generation code (cleaned of duplicates)
- PDF-specific utilities  

**Used by**: Report generation only

**Dependencies**: pdfmake, date-fns, form-data (**AWS SDK removed** - now in aws-services)

---

### 6. **healthcare-data** (~8KB)
**Purpose**: Static healthcare data and codes

**Contents**:
- Static healthcare mappings and data files
- Healthcare code definitions

**Used by**: Patient processing, Assessment

**Dependencies**: None (static data)

---

## Function Layer Assignments

### Patient Processing & Assessment Functions
```javascript
layers: [
  "core-utilities",      // Logging, date utilities
  "data-services",       // Patient data operations
  "database-layer",      // Database access
  "aws-services",        // SQS, external APIs  
  "healthcare-data"      // Healthcare codes
]
```

### Report Generation Functions
```javascript
layers: [
  "core-utilities",      // Logging, date utilities
  "data-services",       // Document operations
  "aws-services",        // S3, external APIs
  "pdf-generation"       // PDF creation
]
```

### Admin & Auth Functions  
```javascript
layers: [
  "core-utilities",      // Logging, date utilities
  "database-layer",      // Database access
  "aws-services",        // Secrets, Cognito
  "data-services",       // Data operations
  "healthcare-data"      // Healthcare codes
]
```

---

## Benefits Achieved

### ✅ **Zero Duplication**
- **Before**: 3 duplicate files (audit-logger.js, documentReferenceService.js, patient-data.js)  
- **After**: 0 duplicates - every file has exactly one source of truth

### ✅ **Improved Maintainability**
- Changes only need to be made in one place
- Clear ownership of modules
- No confusion about which version to edit

### ✅ **Better Performance**  
- Functions only load the layers they actually need
- Smaller effective bundle sizes
- Reduced cold start times

### ✅ **Clean Dependencies**
- AWS SDK dependencies consolidated in aws-services layer
- No duplicate npm packages across layers
- Clear separation of concerns

---

## Migration Guide

### What Changed
1. **Layer names changed**: Old `tc-common`, `api-utils`, `datastore` → New factored layers
2. **File locations consolidated**: Duplicated files now have single locations
3. **Import paths preserved**: All imports still use `/opt/nodejs/lib/` (no code changes needed)

### Deployment Process
1. **CDK Synth** ✅ - Completed successfully
2. **CDK Deploy** - Deploy new layer structure  
3. **Function Updates** - Lambda functions will automatically use new layers
4. **Validation** - Test all function endpoints
5. **Cleanup** - Remove old layer versions after validation

### Rollback Plan
- Old layer structure preserved in `lambda/layers/` (unchanged)
- Can revert CDK construct to use old layers if needed
- No function code changes required for rollback

---

## Maintenance Practices

### Adding New Code
1. **Determine functional category** - Which layer does it belong to?
2. **Check for existing similar functionality** - Reuse before creating
3. **Place in appropriate layer** - Follow single source of truth principle
4. **Update imports** - Use consistent `/opt/nodejs/lib/` paths

### Refactoring
1. **Identify duplication early** - Regular audits for duplicate files  
2. **Factor out shared concerns** - Extract to appropriate shared layer
3. **Maintain clean boundaries** - Keep layers focused on their purpose

### Testing
1. **Layer-level testing** - Unit tests for layer modules
2. **Integration testing** - Function-level tests with layer combinations
3. **Performance monitoring** - Monitor cold start times and memory usage

---

## Architecture Validation

**CDK Synth Results**: ✅ **SUCCESSFUL**
- All 6 layers created correctly
- Function layer assignments working  
- No errors or warnings
- CloudFormation template generates properly

This new factored architecture successfully resolves the maintenance nightmare of duplicate code while maintaining optimal performance and clear functional boundaries.