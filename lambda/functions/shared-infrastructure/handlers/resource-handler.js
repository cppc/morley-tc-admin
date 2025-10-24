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
 * Used by Step Functions
 */
export const resourceRetriever = async ({ token, resourceType, options }) => {
  console.log(`👥 Retrieving ${resourceType} resources`, { options });
  
  const apiUrl = await getApiUrl();
  const results = await retrieveResources(apiUrl, resourceType, token, options);
  
  return transformBundleEntries(results);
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