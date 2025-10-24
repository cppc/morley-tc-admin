/**
 * FHIR Resource Service
 * Handles retrieval and logging of FHIR resources from ThoroughCare API
 */

import axios from 'axios';

/**
 * Retrieve FHIR resources from ThoroughCare API
 * @param {string} baseUrl - FHIR API base URL
 * @param {string} resourceType - FHIR resource type (e.g., 'Patient', 'Observation')
 * @param {string} token - OAuth access token
 * @param {object} options - Query options (id, search parameters, etc.)
 * @returns {Promise<Array>} Array of FHIR resources
 */
export async function retrieveResources(baseUrl, resourceType, token, options = {}) {
  if (!resourceType || !token) {
    throw new Error('Resource type and token are required');
  }

  // Build URL
  let url = `${baseUrl}/${resourceType}`;
  if (options.id) {
    url = `${baseUrl}/${resourceType}/${options.id}`;
  }

  // Build request config
  const config = {
    method: 'get',
    url,
    headers: {
      'Authorization': `Bearer ${token}`
    },
    params: options,
    maxBodyLength: Infinity
  };

  try {
    const response = await axios.request(config);
    const results = response.data.entry || [];
    
    console.log(`✅ Retrieved ${results.length} ${resourceType} resource(s)`);
    
    return results;
  } catch (error) {
    console.error(`❌ Failed to retrieve ${resourceType} resources:`, error.message);
    throw new Error(`Resource retrieval failed: ${error.response?.data?.error || error.message}`);
  }
}

/**
 * Transform FHIR bundle entry to include metadata
 * @param {Array} entries - FHIR bundle entries
 * @returns {Array} Transformed resources with metadata
 */
export function transformBundleEntries(entries) {
  return entries.map(entry => ({
    meta: {
      location: entry.fullUrl,
    },
    ...entry.resource,
  }));
}
