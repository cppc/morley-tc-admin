/**
 * FHIR Authorization Service
 * Handles OAuth authentication with ThoroughCare FHIR API
 */

import axios from 'axios';
import FormData from 'form-data';
import { GetSecretValueCommand, SecretsManagerClient } from "@aws-sdk/client-secrets-manager";

const secretsClient = new SecretsManagerClient({});
let cachedClientId, cachedClientSecret;

/**
 * Retrieve FHIR API credentials from AWS Secrets Manager
 */
async function getCredentials(secretId) {
  if (!secretId) {
    throw new Error('Secret ID is required');
  }

  const command = new GetSecretValueCommand({ SecretId: secretId });
  const response = await secretsClient.send(command);
  const credentials = JSON.parse(response.SecretString);
  
  cachedClientId = credentials.clientId;
  cachedClientSecret = credentials.clientSecret;
  
  return { clientId: cachedClientId, clientSecret: cachedClientSecret };
}

/**
 * Obtain OAuth access token from ThoroughCare FHIR API
 */
export async function authorize(secretId) {
  // Get credentials (from cache or Secrets Manager)
  if (!cachedClientId || !cachedClientSecret) {
    await getCredentials(secretId);
  }

  const formData = new FormData();
  formData.append('client_id', cachedClientId);
  formData.append('client_secret', cachedClientSecret);
  formData.append('grant_type', 'client_credentials');

  try {
    const response = await axios.post(
      'https://api.secure.thoroughcare.com/oauth/token',
      formData,
      {
        headers: formData.getHeaders(),
        maxBodyLength: Infinity
      }
    );

    console.log('✅ FHIR authorization successful');
    
    return {
      accessToken: response.data.access_token,
      tokenType: response.data.token_type,
      expiresIn: response.data.expires_in
    };
  } catch (error) {
    console.error('❌ FHIR authorization failed:', error.message);
    throw new Error(`Authorization failed: ${error.response?.data?.error || error.message}`);
  }
}

/**
 * Clear cached credentials (useful for testing or credential rotation)
 */
export function clearCredentialsCache() {
  cachedClientId = null;
  cachedClientSecret = null;
}
