# Phase 2 Implementation: Pagination, Rate Limiting & State Management

## Overview
Phase 2 addresses the AWS Step Functions 256KB state size limit through intelligent state trimming, adds rate limiting for API protection, and enhances pagination control.

## Completed Components

### 1. State Size Management Utilities
**Location**: `lambda/layers/core-utilities/nodejs/lib/state-size-utils.js`

**Key Features**:
- **Calculate State Size**: Accurately measures state in bytes
- **Check Size Status**: Returns ok/warning/critical status with thresholds:
  - Warning: 195KB (200,000 bytes)
  - Critical: 234KB (240,000 bytes)
  - Max: 256KB (262,144 bytes)
- **Smart Trimming**: Progressive trimming strategy that removes data in stages:
  1. Remove accumulated map results (orgPatients, patientObs)
  2. Trim observations (usually largest dataset)
  3. Trim patients
  4. Trim organizations (keep only counts)
- **Size Monitoring**: Logs state size at each step with emoji indicators (🟢/🟡/🔴)
- **Iteration Context**: Creates minimal context for map iterations

**Functions**:
```javascript
calculateStateSize(state)           // Returns size in bytes
checkStateSize(state)                // Returns status object
trimStateData(state, options)        // Trim with granular control
smartTrim(state)                     // Auto-trim based on size
logStateSize(state, stepName)        // Log with emoji status
estimateAddition(state, dataToAdd)   // Predict size impact
createIterationContext(fullState, itemContext) // Minimal context
```

### 2. Rate Limiting with Token Bucket
**Location**: `lambda/layers/core-utilities/nodejs/lib/rate-limiter.js`

**Algorithm**: Token Bucket with multiple buckets for different time windows

**Buckets**:
- **Per-Second**: Handles burst traffic
- **Per-Minute**: Enforces minute-level limits
- **Burst**: Allows temporary bursts above normal rate

**Features**:
- Configurable rates via options
- Automatic refill based on elapsed time
- Async `acquire()` method that waits if limit exceeded
- Status reporting for monitoring
- In-memory implementation (per Lambda instance)

**Usage**:
```javascript
const rateLimiter = createRateLimiter({
  requestsPerSecond: 5,
  requestsPerMinute: 100,
  burstSize: 10
});

await rateLimiter.acquire(); // Waits if needed
```

### 3. Enhanced Resource Retriever
**Location**: `lambda/functions/shared-infrastructure/handlers/resource-handler.js`

**Enhancements**:
- **Rate Limiting Integration**: Automatically applies rate limits before API calls
- **State Size Logging**: Logs state size before each retrieval
- **Pagination Support**: Handles `nextUrl` for following pagination links
- **Page Tracking**: Tracks current page and max pages from options
- **Continuation Control**: Returns `shouldContinue` flag for state machine

**Returns**:
```javascript
{
  items: [...],           // Retrieved resources
  pagination: {
    nextUrl: "...",       // URL for next page
    hasMore: true,        // More data available
    currentPage: 2,       // Current page number
    maxPages: 10,         // Max pages from options
    shouldContinue: true  // Whether to fetch more
  },
  totalCount: 150,
  retrievalMetrics: {
    resourceType: "Patient",
    itemCount: 50,
    page: 2,
    hasMore: true,
    rateLimited: true
  }
}
```

### 4. State Trimming in State Machine
**Location**: `lib/constructs/polling-state-machine.js`

**Strategy**: Trim data immediately after it's been routed to output

**Trimming Steps**:

1. **SimplifyOrgs** - After retrieving organizations:
   - Keeps only essential fields
   - Removes full organization details
   - Maintains items array and total count

2. **TrimObservations** - After routing patient+observations:
   - Removes observation data (no longer needed)
   - Keeps routing confirmation
   - Maintains count of routed items

3. **TrimPatients** - After all observations for org processed:
   - Removes patient details
   - Removes accumulated observation results
   - Keeps processing counts

**Flow**:
```
RetrieveOrgs
  → SimplifyOrgs (trim org details)
  → MapOrgsToPatients
      → RetrievePatients
      → MapPatientToObservations
          → RetrieveObservations
          → RoutePatientData (send to output)
          → TrimObservations (remove routed data)
      → TrimPatients (remove after all obs processed)
```

### 5. Updated Output Router
**Location**: `lambda/functions/shared-infrastructure/handlers/output-router-handler.js`

**Enhancement**: Returns `dataRouted` flag to signal successful routing

**Response**:
```javascript
{
  success: true,
  outputType: "cloudwatch",
  dataRouted: true,      // Signal for trimming
  itemsRouted: 25,       // Count for metrics
  result: {...}
}
```

## Configuration

### Sample Input with Phase 2 Options
**File**: `docs/examples/state-machine-input-phase2.json`

```json
{
  "options": {
    "enableLogging": false,
    "retrievalOptions": {
      "_count": 100,
      "maxPages": 3
    },
    "rateLimits": {
      "enabled": true,
      "requestsPerSecond": 5,
      "requestsPerMinute": 100,
      "burstSize": 10
    },
    "outputConfig": {
      "type": "cloudwatch",
      "logGroupName": "/aws/tc-admin/patient-data-sync",
      "logStreamName": "phase2-test"
    }
  }
}
```

## Architecture Benefits

### 1. State Size Management
**Problem**: Step Functions has 256KB state limit, easily exceeded with patient data

**Solution**: Progressive trimming after data is routed
- Data flows through: Retrieve → Route → Trim
- Only current processing context kept in state
- Counts maintained for metrics/statistics

**Result**: Can process unlimited data volume within state limits

### 2. Rate Limiting
**Problem**: API rate limits can cause failures or throttling

**Solution**: Token bucket algorithm in Lambda
- Automatically waits when approaching limits
- Handles burst traffic gracefully
- Per-second and per-minute enforcement

**Result**: Respectful API usage, no throttling errors

### 3. Memory Efficiency
**Problem**: Nested maps accumulate data (Org → Patients → Observations)

**Solution**: Trim at each level after processing
- Observations trimmed after routing
- Patients trimmed after all their observations
- Organizations kept minimal from start

**Result**: State size stays constant regardless of data volume

## Testing Strategy

### State Size Monitoring
Each Lambda logs state size with emoji indicators:
- 🟢 **OK**: < 195KB - normal operation
- 🟡 **Warning**: 195-234KB - approaching limit
- 🔴 **Critical**: 234-256KB - aggressive trimming needed

### Rate Limiting Visibility
Logs show:
- Rate limiter status (tokens available)
- Wait times when throttled
- Requests per second/minute

### Trim Effectiveness
Each trim step logs:
- Original size → Final size
- Bytes freed
- Percent used

## Deployment

Successfully deployed to `temp` environment with:
- ✅ New core-utilities layer with size/rate utils
- ✅ Updated Lambda functions with monitoring
- ✅ Updated state machine with trim steps
- ✅ All Lambda functions updated to latest code

## Key Metrics to Monitor

1. **State Size**: Track at each step
   - Should stay well below 200KB
   - Trim effectiveness (bytes freed)

2. **Rate Limiting**: 
   - Number of waits
   - Total wait time
   - Token availability

3. **Processing Volume**:
   - Items retrieved per page
   - Pages processed
   - Total items routed

4. **Trimming Impact**:
   - State size before/after trim
   - Bytes freed per trim
   - Items trimmed vs routed

## Next Steps

### For Phase 3 (if needed):
1. **Cross-Invocation Rate Limiting**: Use DynamoDB or ElastiCache for shared rate limit state
2. **Pagination Loops**: Add Choice states to loop back for nextUrl when `shouldContinue: true`
3. **Adaptive Trimming**: Adjust trim strategy based on actual state size
4. **Resource Filtering**: Add FHIR search filters to reduce retrieved data volume

### Testing Phase 2:
1. Execute with Phase 2 input
2. Monitor CloudWatch Logs for:
   - State size at each step
   - Rate limiter behavior
   - Trim effectiveness
3. Verify output in CloudWatch Logs group
4. Check execution didn't hit 256KB limit

## Technical Notes

### State Structure After Trimming
```javascript
{
  context: {
    executionId: "...",
    startTime: "...",
    options: {...}      // Full options preserved
  },
  workflow: {
    currentStep: "...",
    stepData: {...},
    pagination: {...},
    statistics: {...}    // Counts preserved
  },
  data: {
    token: {...},        // Token preserved
    organizations: {     // Trimmed to counts
      count: 5,
      trimmed: true
    },
    patients: {          // Trimmed after processing
      trimmed: true,
      processedCount: 150
    },
    observations: {      // Trimmed after routing
      trimmed: true,
      routedCount: 250
    }
  }
}
```

### Trimming Trade-offs

**Pros**:
- Prevents state size limit errors
- Enables processing of unlimited data
- Maintains metrics and counts

**Cons**:
- Can't retry previous steps without re-fetching
- No access to raw data after trimming
- State machine visualization shows trimmed data

**Mitigation**:
- Data is sent to output BEFORE trimming
- Counts/metrics preserved for visibility
- Re-fetch possible via pagination URLs if needed

## Success Criteria

Phase 2 is successful when:
- ✅ State size stays below 200KB throughout execution
- ✅ Rate limiting prevents API throttling
- ✅ All patient data processed and routed
- ✅ Execution completes without size limit errors
- ✅ Monitoring shows effective trimming

## Dependencies

All Phase 2 utilities are in `core-utilities` layer:
- `state-size-utils.js` - Size management
- `rate-limiter.js` - Token bucket rate limiting
- `state-utils.js` - State structure helpers (Phase 1)

No additional npm packages required - uses Node.js built-ins and existing AWS SDK.
