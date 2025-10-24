# Common Layer

## Overview
The Common Layer provides foundational utilities and functions that can be shared across all Lambda functions in the Morley PRIMO system without introducing heavy dependencies.

## Purpose
This layer was created to:
- Provide a clean, lightweight foundation for basic utilities
- Avoid code duplication across different layers
- Prevent layer size bloat that could hit AWS Lambda limits
- Create a stable base for future layer restructuring

## Contents

### `nodejs/lib/utils/dateTimeUtils.js`
Centralized date and time utilities that provide:
- Consistent timestamp handling (ISO 8601 UTC)
- FHIR effectiveDateTime parsing and validation
- Display formatting for reports, assessments, and UI
- Timezone-aware processing
- Date comparison and validation functions

**Key Functions:**
- `getCurrentTimestamp()` - Get current UTC timestamp
- `extractObservationTimestamp(observation)` - Extract FHIR effectiveDateTime
- `createTimestampRecord(existingRecord)` - Create database timestamps
- `formatters.*` - Various display formatters (report, compact, assessment, etc.)
- `compareTimestamps()`, `isNewerThan()` - Date comparison utilities

## Usage

### In Lambda Functions
```javascript
import { getCurrentTimestamp, formatters } from '/opt/lib/utils/dateTimeUtils.js';
// or
import { getCurrentTimestamp, formatters } from '/opt/lib/index.js';
```

### In CDK Constructs
The common layer is automatically included in:
- All PatientDataFunction instances (patient processors, TC admin, etc.)
- ReportGeneratorFunction instances
- Future functions that need basic utilities

## Layer Dependencies

### Depends On
- None (intentionally dependency-free for maximum compatibility)

### Used By
- `patient` functions (via common + api + datastore layers)
- `report-generator` functions (via common + pdf-generation layers)
- Future functions as needed

## Size Considerations
- Current size: ~12KB (dateTimeUtils.js only)
- Target: Keep under 1MB total
- Strategy: Only include truly foundational utilities

## Future Enhancements

### Planned Utilities
```javascript
// Future additions to consider:
export * from './utils/validation.js';    // Input validation utilities
export * from './utils/logging.js';       // Structured logging helpers
export * from './utils/errors.js';        // Custom error classes
export * from './utils/constants.js';     // System-wide constants
```

### Layer Restructuring
This common layer is the first step in a larger layer restructuring effort:

1. **Phase 1 (Current)**: Create common layer with dateTimeUtils
2. **Phase 2**: Move basic validation and logging utilities to common
3. **Phase 3**: Slim down existing layers by removing duplicated code
4. **Phase 4**: Create specialized layers for specific domains

## Migration Notes

### From Previous Structure
- `dateTimeUtils.js` was moved from `datastore/lib/utils/` to `common/nodejs/lib/utils/`
- Import paths remain the same: `/opt/lib/utils/dateTimeUtils.js`
- All existing functions continue to work without changes

### Breaking Changes
- None - this is an additive change

## Testing

### Layer Validation
```bash
# Verify layer structure
ls -la lambda/layers/common/nodejs/lib/utils/

# Test CDK synthesis
cd infra && cdk synth -c project_name="primo-tc" -c env_name="dev"
```

### Function Testing
Functions using this layer should continue to work with existing imports:
```javascript
import { getCurrentTimestamp } from '/opt/lib/utils/dateTimeUtils.js';
```

## Best Practices

### Adding New Utilities
1. **Keep it lightweight** - No heavy dependencies
2. **Pure functions preferred** - Avoid state, external dependencies
3. **Well documented** - Clear JSDoc comments
4. **Tested** - Add unit tests for new utilities
5. **Backwards compatible** - Don't break existing imports

### When NOT to Use This Layer
Don't add utilities that:
- Require large dependencies (AWS SDK, database drivers, etc.)
- Are specific to one domain (PDF generation, FHIR processing, etc.)  
- Have complex state management requirements
- Could cause circular dependencies

## Monitoring
- Monitor Lambda cold start times after layer additions
- Watch for layer size approaching limits (50MB zipped, 250MB unzipped)
- Track usage patterns to inform future restructuring# Force rebuild Wed Oct  8 13:04:46 EDT 2025
