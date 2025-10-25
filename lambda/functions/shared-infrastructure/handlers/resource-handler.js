/**
 * Resource Handler
 * Handles FHIR resource retrieval and logging operations
 */

import { retrieveResources, transformBundleEntries } from '../services/fhir-resource-service.js';
import { GetSecretValueCommand, SecretsManagerClient } from "@aws-sdk/client-secrets-manager";

const smClient = new SecretsManagerClient({});
let cachedApiUrl;
const { SECRET_ID } = process.env;

/**
 * Fetch ThoroughCare API URL from Secrets Manager
 */
async function getApiUrl() {
  if (!cachedApiUrl) {
    try {
      const command = new GetSecretValueCommand({ SecretId: SECRET_ID });
      const response = await smClient.send(command);
      if (response.SecretString) {
        const credentials = JSON.parse(response.SecretString);
        cachedApiUrl = credentials.url;
      }
    } catch (error) {
      if (error.name === 'ResourceNotFoundException') {
        console.warn('⚠️  Secret not found, using default URL');
        return 'https://api.secure.thoroughcare.com'; // Default fallback
      }
      throw error;
    }
  }
  return cachedApiUrl;
}

/**
 * Retrieve FHIR resources
 * Used by Step Functions - works with canonical state structure
 * Supports rate limiting, pagination, and filtering
 */
export const resourceRetriever = async (event) => {
  const { token, resourceType, options, searchParams, state, workflow, nextUrl: directNextUrl } = event;
  
  // Check for replay mode - retrieve from DynamoDB instead of API
  const replayMode = state?.context?.options?.replayMode;
  if (replayMode?.enabled) {
    console.log(`🔄 REPLAY MODE: Retrieving ${resourceType} from repository`);
    const { DynamoRepository } = await import('/opt/nodejs/lib/fhir/dynamoFHIRRepository.js');
    const repository = new DynamoRepository(process.env.RESOURCE_TABLE_NAME);
    
    // Query all resources of this type from DynamoDB
    const allResources = await repository.getResources(resourceType);
    
    // Apply pagination
    const maxPages = options?.maxPages || state?.context?.options?.retrievalOptions?.maxPages || 10;
    const currentPage = (workflow?.pagination?.currentPage || 0) + 1;
    const pageSize = options?._count || state?.context?.options?.retrievalOptions?._count || 100;
    
    const startIdx = (currentPage - 1) * pageSize;
    const endIdx = startIdx + pageSize;
    const items = allResources.slice(startIdx, endIdx);
    const hasMore = endIdx < allResources.length;
    const shouldContinue = hasMore && currentPage < maxPages;
    
    console.log(`✅ Retrieved ${items.length} ${resourceType} resources from repository (page ${currentPage}/${maxPages}, total: ${allResources.length})`);
    
    // Return in same format as API retrieval with pagination
    return {
      items,
      pagination: {
        currentPage,
        maxPages,
        shouldContinue,
        hasMore
      },
      totalCount: allResources.length,
      retrievalMetrics: {
        resourceType,
        itemCount: items.length,
        page: currentPage,
        hasMore,
        rateLimited: false,
        fromRepository: true
      }
    };
  }
  
  // Extract nextUrl from workflow.pagination if present (for pagination loops)
  const nextUrl = directNextUrl || workflow?.pagination?.nextUrl || null;
  
  // Import utilities
  const { createRateLimiter } = await import('/opt/nodejs/lib/rate-limiter.js');
  const { logStateSize } = await import('/opt/nodejs/lib/state-size-utils.js');
  const { buildSearchParams } = await import('/opt/nodejs/lib/fhir-search-builder.js');
  
  // Build query parameters from multiple sources
  // searchParams may include _id or _idArray for targeted retrieval
  let queryParams = { ...options, ...searchParams };
  
  // Convert _idArray to _id (comma-separated)
  if (queryParams._idArray && Array.isArray(queryParams._idArray)) {
    const idCount = queryParams._idArray.length;
    queryParams._id = queryParams._idArray.join(',');
    delete queryParams._idArray;
    console.log(`🎯 Targeting ${idCount} specific ${resourceType}(s) via _id`);
  }
  
  // Apply filters from context if present
  const filters = state?.context?.options?.filters;
  if (filters) {
    const filterParams = buildSearchParams(resourceType, filters);
    queryParams = { ...queryParams, ...filterParams };
  }
  
  // Log targeting info if _id present
  if (queryParams._id) {
    const ids = queryParams._id.split(',');
    console.log(`🎯 Targeting ${ids.length} specific ${resourceType}(s) via _id`);
  }
  
  console.log(`👥 Retrieving ${resourceType} resources`, { 
    queryParams,
    nextUrl: nextUrl ? 'using pagination' : 'initial request',
    executionId: state?.executionId || 'unknown',
    currentPage: workflow?.pagination?.currentPage || 0,
    hasFilters: !!filters
  });

  // Log state size if state provided
  if (state) {
    logStateSize(state, `Retrieve-${resourceType}`);
  }

  // Initialize rate limiter if configured
  const rateLimits = state?.context?.options?.rateLimits;
  const rateLimiter = createRateLimiter(rateLimits);

  if (rateLimiter) {
    const status = rateLimiter.getStatus();
    console.log('🛡️ Rate limiter status:', status);
    await rateLimiter.acquire(1);
  }
  
  const apiUrl = await getApiUrl();
  
  // Use nextUrl for pagination or build query from options
  let results;
  if (nextUrl) {
    console.log('🔄 Fetching next page from pagination URL');
    // For nextUrl, we need to make a direct request (FHIR pagination URLs are complete)
    const axios = (await import('axios')).default;
    const response = await axios.get(nextUrl, {
      headers: {
        'Authorization': `Bearer ${token}`,
        'Accept': 'application/fhir+json'
      }
    });
    results = response.data;
  } else {
    results = await retrieveResources(apiUrl, resourceType, token, queryParams);
  }
  
  const items = transformBundleEntries(results);
  const pagination = results.link ? extractPaginationInfo(results.link) : null;
  
  // Check pagination limits from options or workflow
  const maxPages = options?.maxPages || state?.context?.options?.retrievalOptions?.maxPages || 10;
  const currentPage = (workflow?.pagination?.currentPage || 0) + 1;
  
  // Determine if we should continue pagination
  const shouldContinue = pagination?.hasMore && currentPage < maxPages;
  
  console.log(`✅ Retrieved ${items.length} ${resourceType} items (page ${currentPage}/${maxPages})`);
  
  return {
    items,
    pagination: pagination ? {
      ...pagination,
      currentPage,
      maxPages,
      shouldContinue
    } : null,
    totalCount: results.total || items.length,
    retrievalMetrics: {
      resourceType,
      itemCount: items.length,
      page: currentPage,
      hasMore: pagination?.hasMore || false,
      rateLimited: rateLimiter ? true : false
    }
  };
}

/**
 * Extract pagination info from FHIR bundle links
 */
function extractPaginationInfo(links) {
  const pagination = {};
  
  for (const link of links) {
    if (link.relation === 'next') {
      pagination.nextUrl = link.url;
      pagination.hasMore = true;
    } else if (link.relation === 'previous') {
      pagination.previousUrl = link.url;
    } else if (link.relation === 'self') {
      pagination.currentUrl = link.url;
    }
  }
  
  return Object.keys(pagination).length > 0 ? pagination : null;
}

/**
 * Log FHIR resources to DynamoDB
 * Used by Step Functions
 */
export const resourceLogger = async (event) => {
  console.log(`📝 Logging ${event.resources?.length || 0} resources`);
  
  // Import DynamoRepository on-demand to avoid circular dependencies
  const { DynamoRepository } = await import('/opt/nodejs/lib/fhir/dynamoFHIRRepository.js');
  const repository = new DynamoRepository(process.env.RESOURCE_TABLE_NAME);
  
  const response = await repository.createBatch(event.resources);
  console.log('✅ Resources logged successfully');
  
  return response;
}

export const eventLogger = async (event, context) => {
  console.debug("Start lambda ----------------", event);
  console.log('🏥 Patient Record Processor started', {
    requestId: context.awsRequestId,
    eventSource: event.Records ? 'SQS' : event.source || 'Direct',
    recordCount: event.Records?.length || 1
  });
  return { statusCode: 200 };
}

// Default export for resource retrieval
export default resourceRetriever;