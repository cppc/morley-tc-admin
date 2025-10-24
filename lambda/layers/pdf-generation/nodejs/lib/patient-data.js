/**
 * Simplified patient-data module for PDF generation layer
 * Contains only the FHIR authorization functionality needed by report generator
 */

import { GetSecretValueCommand, SecretsManagerClient } from "@aws-sdk/client-secrets-manager";
import FormData from 'form-data';
import axios from 'axios';

const client = new SecretsManagerClient({});

let clientId, clientSecret;

const getCredentials = async (secretId) => {
  if (!secretId) {
    throw new Error('SECRET_ID not provided');
  }
  
  const command = new GetSecretValueCommand({ SecretId: secretId });
  const response = await client.send(command);
  
  if (response.SecretString) {
    const creds = JSON.parse(response.SecretString);
    clientId = creds.clientId;
    clientSecret = creds.clientSecret;
  } else {
    throw new Error('No secret string found in response');
  }
};

/**
 * Get FHIR API authorization token
 * This is the only function from patient-data.js that the report generator uses
 */
export async function authorizer() {
  const SECRET_ID = process.env.SECRET_ID;
  
  if (!SECRET_ID) {
    throw new Error('SECRET_ID environment variable not set');
  }

  // Get credentials if we don't have them cached
  if (!clientId || !clientSecret) {
    await getCredentials(SECRET_ID);
  }

  // Prepare OAuth request
  let data = new FormData();
  data.append('client_id', clientId);
  data.append('client_secret', clientSecret);
  data.append('grant_type', 'client_credentials');

  try {
    const config = {
      method: 'post',
      maxBodyLength: Infinity,
      url: 'https://api.secure.thoroughcare.com/oauth/token',
      headers: {
        ...data.getHeaders()
      },
      data,
    };

    const response = await axios.request(config);
    
    console.log('✅ Successfully obtained FHIR authorization token');
    
    return response.data;
    
  } catch (error) {
    console.error('❌ Failed to get FHIR authorization token:', error.message);
    
    return {
      statusCode: error.response?.status || 500,
      body: JSON.stringify({
        message: error.message
      })
    };
  }
}
