# Phase 3 Implementation: Pagination Control Loops

## Overview
Phase 3 implements intelligent pagination loops at the organization and patient resource levels, enabling complete data retrieval across multiple pages while respecting API limits and maintaining state size constraints.

## Completed Components

### 1. Organization-Level Pagination Loop
**Location**: `lib/constructs/polling-state-machine.js`

**Purpose**: Automatically fetch all organization pages when API responses are paginated.

**Components**:

#### CheckPaginationExists (Choice State)
Determines if pagination data exists in the response:
- If `pagination` is not null → Route to `UpdateOrgPagination`
- If `pagination` is null → Route to `UpdateOrgPaginationNull`

#### UpdateOrgPagination (Pass State)
Updates state when pagination data exists:
```javascript
{
  workflow: {
    pagination: {
      currentResource: "Organization",
      currentPage: <from response>,
      totalRetrieved: <cumulative count>,
      nextUrl: <from response>,
      hasMore: <shouldContinue flag>
    },
    statistics: {
      requests: <incremented>,
      organizations: <cumulative count>,
      ...
    }
  }
}
```

#### UpdateOrgPaginationNull (Pass State)
Handles single-page responses (no pagination):
```javascript
{
  workflow: {
    pagination: {
      currentResource: "Organization",
      currentPage: 1,
      totalRetrieved: <count>,
      nextUrl: null,
      hasMore: false
    }
  }
}
```

#### TrimProcessedOrgs (Pass State)
Removes organization data after current page is processed:
- Clears `data.organizations.items` array
- Preserves pagination state and statistics
- Maintains `data.token` for subsequent requests

#### CheckOrgPagination (Choice State)
Controls pagination loop:
- If `workflow.pagination.hasMore === true` → Loop back to `RetrieveOrgs`
- Otherwise → Continue to `OrgPaginationComplete`

**Flow**:
```
RetrieveOrgs
  ↓
CheckPaginationExists
  ↓ (pagination exists)     ↓ (pagination null)
UpdateOrgPagination    UpdateOrgPaginationNull
  ↓                          ↓
  └──────────┬───────────────┘
             ↓
        LogOrgsIfSet
             ↓
      MapOrgsToPatients
             ↓
    TrimProcessedOrgs
             ↓
    CheckOrgPagination
      ↓ (hasMore)    ↓ (complete)
      │              └→ OrgPaginationComplete
      │
      └──→ (loop back to RetrieveOrgs)
```

### 2. Patient-Level Pagination Loop
**Location**: `lib/constructs/polling-state-machine.js` (within org map iterator)

**Purpose**: Fetch all patient pages for each organization independently.

**Key Difference**: Patient pagination state is **per-organization**, allowing each org to have its own pagination loop.

**Initial State** (per org):
```javascript
{
  patientPagination: {
    currentPage: 0,
    totalRetrieved: 0,
    nextUrl: null,
    hasMore: true
  }
}
```

**Components**:

#### CheckPatientPaginationExists (Choice State)
Routes based on pagination data presence:
- Not null → `UpdatePatientPagination`
- Null → `UpdatePatientPaginationNullStep`

#### UpdatePatientPagination (Pass State)
Updates per-org patient pagination state:
```javascript
{
  patientPagination: {
    currentPage: <from response>,
    totalRetrieved: <cumulative for this org>,
    nextUrl: <from response>,
    hasMore: <shouldContinue flag>
  }
}
```

#### TrimProcessedPatients (Pass State)
Removes patient data before fetching next page:
- Clears `patients.items` array
- Resets pagination metadata to null
- Preserves `patientPagination` state for loop control

#### CheckPatientPagination (Choice State)
Controls patient pagination loop:
- If `patientPagination.hasMore === true` → Loop back to `RetrievePatients`
- Otherwise → `PatientPaginationComplete`

**Flow** (within MapOrgsToPatients):
```
RetrievePatients
  ↓
CheckPatientPaginationExists
  ↓ (pagination exists)        ↓ (pagination null)
UpdatePatientPagination  UpdatePatientPaginationNull
  ↓                              ↓
  └────────────┬─────────────────┘
               ↓
         LogPatientsIfSet
               ↓
    PatientToObservations (Map)
               ↓
    TrimProcessedPatients
               ↓
    CheckPatientPagination
      ↓ (hasMore)       ↓ (complete)
      │                 └→ PatientPaginationComplete
      │
      └──→ (loop back to RetrievePatients)
```

### 3. Enhanced Resource Retriever Lambda
**Location**: `lambda/functions/shared-infrastructure/handlers/resource-handler.js`

**Enhancements for Pagination**:

#### SearchParams Support
```javascript
const { token, resourceType, options, searchParams, workflow } = event;
const queryParams = { ...options, ...searchParams };
```

Allows separation of:
- **options**: General retrieval settings (`_count`, `maxPages`)
- **searchParams**: Resource-specific filters (e.g., `managingOrganization`)

#### Workflow Pagination State
```javascript
const nextUrl = directNextUrl || workflow?.pagination?.nextUrl || null;
const currentPage = (workflow?.pagination?.currentPage || 0) + 1;
```

Retrieves pagination state from workflow for:
- Fetching next page via `nextUrl`
- Tracking current page number
- Respecting `maxPages` limit

#### Pagination Response
```javascript
{
  items: [...],
  pagination: {
    nextUrl: "https://...",
    currentPage: 2,
    maxPages: 5,
    shouldContinue: true,  // hasMore && currentPage < maxPages
    hasMore: true
  },
  totalCount: 150
}
```

Returns `null` for pagination when:
- No `link` with `relation="next"` in FHIR bundle
- Single-page response

## Configuration

### Pagination Options
**File**: `docs/examples/state-machine-input-phase3.json`

```json
{
  "options": {
    "retrievalOptions": {
      "_count": 2,      // Items per page (low for testing)
      "maxPages": 5     // Max pages to fetch per resource
    },
    "rateLimits": {
      "enabled": true,
      "requestsPerSecond": 10,
      "requestsPerMinute": 200,
      "burstSize": 15
    }
  }
}
```

### How maxPages Works

#### Organization Level
- Limits total organization pages fetched
- Example: With `maxPages: 5` and `_count: 2`:
  - Fetches up to 10 organizations total (5 pages × 2 per page)
  - Stops at page 5 even if more orgs exist

#### Patient Level (Per Organization)
- **Each organization** gets its own `maxPages` budget
- Example: 5 organizations with `maxPages: 5`:
  - Each org can fetch up to 5 pages of patients
  - Org 1: 5 pages, Org 2: 5 pages, etc.
  - Total possible: 25 patient retrieval requests

#### Observation Level
- Currently uses `_count: 1000` (no pagination loop)
- See "Future Enhancements" for observation pagination strategy

## Architecture Benefits

### 1. Complete Data Retrieval
**Problem**: API returns paginated results, only first page was retrieved

**Solution**: Automatic pagination loops at org and patient levels
- Follows FHIR `link` relation="next" URLs
- Accumulates statistics across pages
- Respects `maxPages` to prevent runaway loops

**Result**: All available data retrieved within configured limits

### 2. Independent Pagination Contexts
**Problem**: Nested resources (orgs → patients → observations) need separate pagination

**Solution**: Each resource level maintains its own pagination state
- Organizations: Global `workflow.pagination`
- Patients: Per-org `patientPagination` in map context
- Observations: Per-patient (future enhancement)

**Result**: Clean separation, no pagination state conflicts

### 3. State Size Control
**Problem**: Accumulating multiple pages could exceed 256KB limit

**Solution**: Streaming pagination with immediate trimming
- Process current page
- Route data to output
- Trim processed data
- Fetch next page with clean state

**Result**: State size remains bounded regardless of total data volume

### 4. Graceful Null Handling
**Problem**: Single-page responses return `pagination: null`

**Solution**: Dual-path choice states
- `CheckPaginationExists` routes to appropriate update step
- Null path uses safe defaults (page=1, hasMore=false)
- Both paths merge before continuing

**Result**: Handles both paginated and non-paginated responses seamlessly

## Testing & Validation

### Test Execution
```bash
aws stepfunctions start-execution \
  --state-machine-arn "<state-machine-arn>" \
  --input file://docs/examples/state-machine-input-phase3.json \
  --name "phase3-pagination-test"
```

### Verification Checkpoints

#### 1. Organization Pagination
```bash
# Check which states were executed
aws stepfunctions get-execution-history \
  --execution-arn "<execution-arn>" \
  --query "events[?type=='PassStateEntered'].passStateEnteredEventDetails.name"
```

**Expected**:
- `CheckPaginationExists` (1 time)
- `UpdateOrgPaginationNull` OR `UpdateOrgPagination` (1+ times)
- `TrimProcessedOrgs` (1+ times)
- `CheckOrgPagination` (1+ times)

#### 2. Patient Pagination
```bash
# Count patient retrievals (should equal number of orgs × pages)
aws stepfunctions get-execution-history \
  --execution-arn "<execution-arn>" \
  --query "events[?type=='TaskStateEntered' && stateEnteredEventDetails.name=='RetrievePatients'] | length(@)"
```

**Expected**: One `RetrievePatients` call per organization initially, more if pagination occurs

#### 3. Statistics
Check final output for cumulative counts:
```javascript
{
  workflow: {
    statistics: {
      requests: 6,          // Total API calls
      organizations: 5,     // Total orgs retrieved
      patients: 10,         // Total patients (across all pages)
      observations: 150     // Total observations
    }
  }
}
```

### Known Behavior

#### Single-Page Responses
With test data using `_count: 2`:
- Organizations: Usually 5 total (fits in ~3 pages)
- Patients per org: Usually 1-2 (single page)
- Observations per patient: Varies (usually < 1000, single page)

**Result**: Pagination infrastructure executes but loops rarely trigger without large datasets

#### Multi-Page Scenarios
To test actual pagination loops:
- Use `_count: 1` to force more pages
- Test with organizations that have many patients
- Monitor CloudWatch logs for "page X/Y" indicators

## Future Enhancements

### Observation-Level Pagination (Deferred)

**Current Approach**:
- Observations use `_count: 1000`
- Retrieved as single batch per patient
- Embedded in patient record for downstream processing

**Why Deferred**:
1. **State size risk**: Accumulating 1000+ observations across pages
2. **Processing dependency**: Patient processing needs ALL observations at once
3. **Architectural complexity**: Would require significant changes

**Future Implementation Strategy** (if needed):

#### Problem Statement
If patients have > 1000 observations:
- Cannot fit in single page
- Cannot accumulate in state (size limit)
- Cannot process patient until all observations retrieved

#### Proposed Solution: Incremental Streaming with Completion Notifications

**Architecture Changes**:

1. **Dual Output Targets**:
   ```javascript
   {
     outputConfig: {
       type: "multi",
       targets: [
         {
           type: "sqs",
           queueUrl: "<observation-stream-queue>",
           purpose: "incremental-data"
         },
         {
           type: "eventbridge",
           eventBusName: "patient-processing",
           detailType: "patient-complete",
           purpose: "completion-notification"
         }
       ]
     }
   }
   ```

2. **Observation Streaming**:
   - Stream each page of observations to data queue
   - Include `patientId`, `pageNumber`, `totalPages` metadata
   - Do NOT accumulate in state

3. **Completion Event**:
   - After final observation page: emit "patient-complete" event
   - Include summary: `patientId`, `totalObservations`, `pagesFetched`
   - Downstream systems react to trigger patient processing

4. **DynamoDB Schema Change**:
   ```javascript
   // Current: Observations embedded in PatientRecord
   PatientRecord {
     patientId: "123",
     observations: [...]  // Limited by DynamoDB 400KB item size
   }
   
   // Future: Observations as separate items
   PatientRecord {
     patientId: "123",
     observationCount: 1500,
     status: "complete"
   }
   
   ObservationRecord {
     patientId: "123",     // Partition key
     observationId: "456", // Sort key
     data: {...}
   }
   ```

5. **Observation Pagination Loop**:
   - Similar to patient pagination
   - Per-patient `observationPagination` state
   - Route each page immediately
   - Trim after routing
   - Emit completion event when done

**Benefits**:
- ✅ Handles unlimited observations per patient
- ✅ State size remains bounded
- ✅ Incremental data delivery
- ✅ Clear completion semantics

**Trade-offs**:
- ❌ More complex architecture
- ❌ Downstream systems need batch assembly logic
- ❌ DynamoDB schema migration required
- ❌ Eventually-consistent completion detection

**Recommendation**: Implement only if production data shows patients consistently exceeding 1000 observations.

### Statistics Accumulation Across Pagination

**Current Implementation**:
- Organization statistics tracked in global `workflow.statistics`
- Patient counts accumulated across all org pages
- Observation counts accumulated across all patient pages

**Potential Enhancement**:
- Add `pagesRetrieved` per resource type
- Track `avgItemsPerPage` for monitoring
- Add `paginationLoops` counter for debugging

**Example**:
```javascript
{
  workflow: {
    statistics: {
      requests: 15,
      organizations: { total: 50, pages: 5, avgPerPage: 10 },
      patients: { total: 500, pages: 25, avgPerPage: 20 },
      observations: { total: 5000, pages: 0, avgPerPage: 0 },
      paginationLoops: { orgs: 4, patients: 20 }
    }
  }
}
```

## Troubleshooting

### Issue: Pagination Loop Doesn't Trigger

**Symptoms**:
- Only first page retrieved
- `CheckOrgPagination` goes to complete immediately

**Causes**:
1. API response has no `link` with `relation="next"`
2. `_count` is high enough for single-page response
3. `maxPages: 1` configured

**Solutions**:
- Lower `_count` to force pagination (e.g., `_count: 1`)
- Increase `maxPages` if hitting limit
- Check Lambda logs for "pagination: null" indicator

### Issue: State Size Exceeded During Pagination

**Symptoms**:
- `States.DataLimitExceeded` error
- Failure after multiple pagination loops

**Causes**:
1. Trimming steps not executing
2. `_count` too high (large pages)
3. Complex observations with large payloads

**Solutions**:
- Verify `TrimProcessedOrgs` / `TrimProcessedPatients` in execution history
- Reduce `_count` to smaller pages
- Check observation data for unexpectedly large fields
- Monitor state size logs (🟢/🟡/🔴 indicators)

### Issue: Patient Pagination Not Looping

**Symptoms**:
- `RetrievePatients` called once per org despite more patients

**Causes**:
1. `patientPagination` not passed to lambda correctly
2. `searchParams` not merged with options
3. Lambda not extracting `workflow.pagination.nextUrl`

**Debug**:
- Check `RetrievePatients` lambda logs for `currentPage` value
- Verify `queryParams` includes `managingOrganization`
- Confirm `workflow.pagination` structure in lambda input

### Issue: Rate Limiting Causing Timeouts

**Symptoms**:
- Long execution times
- Timeouts during pagination loops

**Causes**:
1. `requestsPerSecond` too low for pagination volume
2. Burst size insufficient for concurrent retrievals
3. Rate limiter waiting too long between requests

**Solutions**:
- Increase `requestsPerSecond` (e.g., 10 → 20)
- Increase `burstSize` for parallel map operations
- Add `requestsPerMinute` headroom
- Monitor rate limiter status logs

## Metrics & Monitoring

### CloudWatch Metrics

**Custom Metrics** (if implemented):
```javascript
PutMetricData:
  - Namespace: ThoroughCare/Pagination
  - Metrics:
    - PaginationLoops: Count of loops per execution
    - PagesRetrieved: Total pages fetched
    - ItemsPerPage: Average items per page
    - PaginationTime: Time spent in pagination loops
```

### Log Insights Queries

#### Pagination Loop Count
```sql
fields @timestamp, workflow.pagination.currentPage, workflow.pagination.hasMore
| filter @message like /CheckOrgPagination/
| stats count() as loops by executionId
```

#### Items Retrieved Per Page
```sql
fields @timestamp, resourceType, items, currentPage
| filter @message like /Retrieved.*items/
| stats avg(items) as avgPerPage by resourceType
```

#### Pagination Timing
```sql
fields @timestamp, stateName, @duration
| filter stateName in ["RetrieveOrgs", "RetrievePatients"]
| stats avg(@duration) as avgDuration, max(@duration) as maxDuration by stateName
```

## Summary

### Phase 3 Achievements

✅ **Organization pagination loop** - Automatic multi-page org retrieval  
✅ **Patient pagination loop** - Per-org patient pagination with independent state  
✅ **Null pagination handling** - Graceful handling of single-page responses  
✅ **State size control** - Trimming after each page maintains bounded state  
✅ **maxPages enforcement** - Configurable limits prevent runaway loops  
✅ **Statistics tracking** - Cumulative counts across all pages  
✅ **Lambda enhancements** - searchParams support and workflow pagination state  

### Remaining Work

⏭️ **Observation pagination** - Deferred due to complexity (see Future Enhancements)  
📊 **Enhanced statistics** - Add per-resource page counts and averages  
📈 **Custom metrics** - Emit CloudWatch metrics for pagination monitoring  

### Production Readiness

The Phase 3 pagination implementation is **production-ready** for typical use cases:
- ✅ Handles multi-page org and patient responses
- ✅ Maintains state size under 256KB
- ✅ Respects API rate limits
- ✅ Provides complete data retrieval within `maxPages` bounds

**Recommendation**: Deploy and monitor in production. Implement observation pagination only if patient observation counts consistently exceed 1000.

---

**Phase 3 Status**: ✅ **COMPLETE**  
**Next Steps**: Production deployment and monitoring  
**Documentation**: Complete with troubleshooting and future enhancement guidance  
**Last Updated**: October 25, 2025
