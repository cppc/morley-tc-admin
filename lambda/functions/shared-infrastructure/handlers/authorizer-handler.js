/**
 * Authorizer Handler
 * Obtains OAuth token from ThoroughCare FHIR API
 * Accepts and returns canonical state structure
 */

import { authorize } from '../services/fhir-auth-service.js';
import { setToken, updateStep } from '/opt/nodejs/lib/state-utils.js';

const { SECRET_ID } = process.env;

export const handler = async (event, context) => {
  console.log('🔐 Starting FHIR authorization', {
    requestId: context.awsRequestId,
    executionId: event.executionId || event.context?.executionId || 'unknown'
  });

  try {
    // State is passed from InitializeState step
    const authResult = await authorize(SECRET_ID);
    
    console.log('✅ Authorization successful');
    
    // Update state with token and step
    const tokenData = {
      access_token: authResult.accessToken,
      token_type: authResult.tokenType,
      expires_in: authResult.expiresIn,
      obtained_at: new Date().toISOString()
    };

    let updatedState = setToken(event, tokenData);
    updatedState = updateStep(updatedState, 'Authorize', { success: true });

    return updatedState;

  } catch (error) {
    console.error('❌ Authorization failed:', error);
    
    throw new Error(`Authorization failed: ${error.message}`);
  }
};

export default handler;
