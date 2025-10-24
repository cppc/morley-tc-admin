/**
 * Authorizer Handler
 * Obtains OAuth token from ThoroughCare FHIR API
 */

import { authorize } from '../services/fhir-auth-service.js';

const { SECRET_ID } = process.env;

export const handler = async (event, context) => {
  console.log('🔐 Starting FHIR authorization', {
    requestId: context.awsRequestId
  });

  try {
    const authResult = await authorize(SECRET_ID);
    
    console.log('✅ Authorization successful');
    
    return {
      access_token: authResult.accessToken,
      token_type: authResult.tokenType,
      expires_in: authResult.expiresIn
    };
  } catch (error) {
    console.error('❌ Authorization failed:', error);
    
    return {
      statusCode: error.response?.status || 500,
      body: JSON.stringify({
        message: error.message
      })
    };
  }
};

export default handler;
