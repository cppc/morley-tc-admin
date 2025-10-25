/**
 * Execution Targeting
 * Handles targeting specific organizations, patients, or patient lists
 */

/**
 * Apply targeting to organizations list
 * @param {Array} organizations - Full list of organizations
 * @param {object} targeting - Targeting configuration
 * @returns {Array} Filtered organizations
 */
export function applyOrgTargeting(organizations, targeting = {}) {
  if (!targeting || !targeting.organizationIds) {
    return organizations;
  }
  
  const targetIds = Array.isArray(targeting.organizationIds) 
    ? targeting.organizationIds 
    : [targeting.organizationIds];
  
  const filtered = organizations.filter(org => 
    targetIds.includes(org.id) || targetIds.includes(String(org.id))
  );
  
  console.log(`🎯 Targeting: Filtered ${organizations.length} orgs to ${filtered.length} targeted orgs`);
  
  return filtered;
}

/**
 * Apply targeting to patients list
 * @param {Array} patients - Full list of patients
 * @param {object} targeting - Targeting configuration
 * @returns {Array} Filtered patients
 */
export function applyPatientTargeting(patients, targeting = {}) {
  if (!targeting || !targeting.patientIds) {
    return patients;
  }
  
  const targetIds = Array.isArray(targeting.patientIds)
    ? targeting.patientIds
    : [targeting.patientIds];
  
  const filtered = patients.filter(patient =>
    targetIds.includes(patient.id) || targetIds.includes(String(patient.id))
  );
  
  console.log(`🎯 Targeting: Filtered ${patients.length} patients to ${filtered.length} targeted patients`);
  
  return filtered;
}

/**
 * Check if execution should skip organization iteration
 * @param {object} targeting - Targeting configuration
 * @returns {boolean} True if should skip org iteration
 */
export function shouldSkipOrgIteration(targeting = {}) {
  // Skip org iteration if targeting specific patients directly
  if (targeting.skipOrgIteration === true) {
    return true;
  }
  
  // Auto-skip if patient IDs or patient list specified without org IDs
  if ((targeting.patientIds || targeting.patientList) && !targeting.organizationIds) {
    console.log('🎯 Targeting: Auto-skipping org iteration (targeting patients directly)');
    return true;
  }
  
  return false;
}

/**
 * Build FHIR search params for direct patient retrieval
 * @param {object} targeting - Targeting configuration
 * @returns {object} Search parameters
 */
export function buildDirectPatientSearch(targeting = {}) {
  const params = {};
  
  if (targeting.patientIds) {
    const ids = Array.isArray(targeting.patientIds)
      ? targeting.patientIds
      : [targeting.patientIds];
    
    // FHIR allows comma-separated _id parameter
    params._id = ids.join(',');
  }
  
  if (targeting.patientList) {
    // Patient list would be resolved to IDs by a separate service
    // For now, we'll include it as a marker
    params._list = targeting.patientList;
  }
  
  return params;
}

/**
 * Validate targeting configuration
 * @param {object} targeting - Targeting configuration
 * @returns {object} Validation result { valid: boolean, errors: [] }
 */
export function validateTargeting(targeting = {}) {
  const errors = [];
  
  // Validate organizationIds
  if (targeting.organizationIds !== undefined) {
    const ids = Array.isArray(targeting.organizationIds)
      ? targeting.organizationIds
      : [targeting.organizationIds];
    
    if (ids.length === 0) {
      errors.push('organizationIds array cannot be empty');
    }
    
    for (const id of ids) {
      if (typeof id !== 'number' && typeof id !== 'string') {
        errors.push(`Invalid organization ID: ${id} (must be number or string)`);
      }
    }
  }
  
  // Validate patientIds
  if (targeting.patientIds !== undefined) {
    const ids = Array.isArray(targeting.patientIds)
      ? targeting.patientIds
      : [targeting.patientIds];
    
    if (ids.length === 0) {
      errors.push('patientIds array cannot be empty');
    }
    
    for (const id of ids) {
      if (typeof id !== 'number' && typeof id !== 'string') {
        errors.push(`Invalid patient ID: ${id} (must be number or string)`);
      }
    }
  }
  
  // Validate skipOrgIteration
  if (targeting.skipOrgIteration !== undefined && typeof targeting.skipOrgIteration !== 'boolean') {
    errors.push('skipOrgIteration must be a boolean');
  }
  
  // Check for conflicting configurations
  if (targeting.skipOrgIteration === false && targeting.patientIds && !targeting.organizationIds) {
    errors.push('Cannot set skipOrgIteration=false when targeting patients without organizationIds');
  }
  
  return {
    valid: errors.length === 0,
    errors
  };
}

/**
 * Get targeting summary for logging
 * @param {object} targeting - Targeting configuration
 * @returns {string} Human-readable summary
 */
export function getTargetingSummary(targeting = {}) {
  if (!targeting || Object.keys(targeting).length === 0) {
    return 'No targeting (process all resources)';
  }
  
  const parts = [];
  
  if (targeting.organizationIds) {
    const ids = Array.isArray(targeting.organizationIds)
      ? targeting.organizationIds
      : [targeting.organizationIds];
    parts.push(`${ids.length} organization(s)`);
  }
  
  if (targeting.patientIds) {
    const ids = Array.isArray(targeting.patientIds)
      ? targeting.patientIds
      : [targeting.patientIds];
    parts.push(`${ids.length} patient(s)`);
  }
  
  if (targeting.patientList) {
    parts.push(`patient list: ${targeting.patientList}`);
  }
  
  if (targeting.skipOrgIteration) {
    parts.push('(skip org iteration)');
  }
  
  return `Targeting: ${parts.join(', ')}`;
}

/**
 * Targeting presets for common scenarios
 */
export const TargetingPresets = {
  /**
   * Single organization
   */
  singleOrg: (orgId) => ({
    organizationIds: [orgId]
  }),
  
  /**
   * Multiple organizations
   */
  multipleOrgs: (orgIds) => ({
    organizationIds: Array.isArray(orgIds) ? orgIds : [orgIds]
  }),
  
  /**
   * Single patient (skip org iteration)
   */
  singlePatient: (patientId) => ({
    patientIds: [patientId],
    skipOrgIteration: true
  }),
  
  /**
   * Multiple patients (skip org iteration)
   */
  multiplePatients: (patientIds) => ({
    patientIds: Array.isArray(patientIds) ? patientIds : [patientIds],
    skipOrgIteration: true
  }),
  
  /**
   * Patients within specific organizations
   */
  patientsInOrgs: (patientIds, orgIds) => ({
    organizationIds: Array.isArray(orgIds) ? orgIds : [orgIds],
    patientIds: Array.isArray(patientIds) ? patientIds : [patientIds],
    skipOrgIteration: false
  }),
  
  /**
   * Patient list (named cohort)
   */
  patientList: (listName) => ({
    patientList: listName,
    skipOrgIteration: true
  })
};

export default {
  applyOrgTargeting,
  applyPatientTargeting,
  shouldSkipOrgIteration,
  buildDirectPatientSearch,
  validateTargeting,
  getTargetingSummary,
  TargetingPresets
};
