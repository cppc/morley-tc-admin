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
 * Supports rate limiting and pagination
 */
export const resourceRetriever = async (event) => {
  const { token, resourceType, options, state, nextUrl } = event;
  
  console.log(`👥 Retrieving ${resourceType} resources`, { 
    options,
    nextUrl: nextUrl ? 'using pagination' : 'initial request',
    executionId: state?.executionId || 'unknown'
  });

  // Import utilities
  const { createRateLimiter } = await import('/opt/nodejs/lib/rate-limiter.js');
  const { logStateSize } = await import('/opt/nodejs/lib/state-size-utils.js');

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
    results = await retrieveResources(apiUrl, resourceType, token, options);
  }
  
  const items = transformBundleEntries(results);
  const pagination = results.link ? extractPaginationInfo(results.link) : null;
  
  // Check pagination limits from options
  const maxPages = state?.context?.options?.retrievalOptions?.maxPages || 10;
  const currentPage = (state?.workflow?.pagination?.currentPage || 0) + 1;
  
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