/**
 * FHIR Search Parameter Builder
 * Builds FHIR-compliant search parameters from filter options
 */

/**
 * Build FHIR search parameters from filter configuration
 * @param {string} resourceType - FHIR resource type
 * @param {object} filters - Filter configuration
 * @returns {object} FHIR search parameters
 */
export function buildSearchParams(resourceType, filters = {}) {
  const params = {};
  
  // Apply date range filters
  if (filters.dateRange) {
    applyDateRange(params, filters.dateRange, resourceType);
  }
  
  // Apply resource-specific filters
  if (filters.resourceFilters && filters.resourceFilters[resourceType]) {
    Object.assign(params, filters.resourceFilters[resourceType]);
  }
  
  // Apply conditional retrieval (lastUpdated)
  if (filters.modifiedSince) {
    params['_lastUpdated'] = formatDateSearch('ge', filters.modifiedSince);
  }
  
  // Apply search modifiers
  if (filters.sort) {
    params['_sort'] = filters.sort;
  }
  
  if (filters.include) {
    params['_include'] = filters.include;
  }
  
  if (filters.revinclude) {
    params['_revinclude'] = filters.revinclude;
  }
  
  return params;
}

/**
 * Apply date range filters based on resource type
 * @param {object} params - Parameters object to modify
 * @param {object} dateRange - Date range configuration
 * @param {string} resourceType - FHIR resource type
 */
function applyDateRange(params, dateRange, resourceType) {
  const { start, end, field } = dateRange;
  
  // Determine the appropriate date field for the resource type
  const dateField = field || getDefaultDateField(resourceType);
  
  if (!dateField) {
    console.warn(`⚠️  No default date field for ${resourceType}, skipping date range filter`);
    return;
  }
  
  // Build FHIR date range search
  if (start && end) {
    // Range search: field=ge<start>&field=le<end>
    params[dateField] = [
      formatDateSearch('ge', start),
      formatDateSearch('le', end)
    ];
  } else if (start) {
    // Greater than or equal
    params[dateField] = formatDateSearch('ge', start);
  } else if (end) {
    // Less than or equal
    params[dateField] = formatDateSearch('le', end);
  }
}

/**
 * Get default date field for FHIR resource type
 * @param {string} resourceType - FHIR resource type
 * @returns {string|null} Default date field name
 */
function getDefaultDateField(resourceType) {
  const dateFields = {
    'Observation': 'date',
    'Patient': 'birthdate',
    'Encounter': 'date',
    'Condition': 'onset-date',
    'Procedure': 'date',
    'MedicationRequest': 'authoredon',
    'DiagnosticReport': 'date',
    'Immunization': 'date',
    'AllergyIntolerance': 'date'
  };
  
  return dateFields[resourceType] || null;
}

/**
 * Format date for FHIR search with prefix
 * @param {string} prefix - FHIR search prefix (eq, ne, gt, lt, ge, le, sa, eb, ap)
 * @param {string|Date} date - Date value
 * @returns {string} Formatted FHIR date search string
 */
export function formatDateSearch(prefix, date) {
  // Convert to ISO date string if Date object
  const dateStr = date instanceof Date ? date.toISOString().split('T')[0] : date;
  
  // Return with prefix
  return `${prefix}${dateStr}`;
}

/**
 * Validate FHIR search parameters for resource type
 * @param {string} resourceType - FHIR resource type
 * @param {object} params - Search parameters to validate
 * @returns {object} Validation result { valid: boolean, errors: [] }
 */
export function validateSearchParams(resourceType, params) {
  const errors = [];
  
  // Validate date formats
  for (const [key, value] of Object.entries(params)) {
    if (key.includes('date') || key.includes('Date') || key === '_lastUpdated') {
      const dateValues = Array.isArray(value) ? value : [value];
      
      for (const dateValue of dateValues) {
        if (!isValidFHIRDate(dateValue)) {
          errors.push(`Invalid date format for ${key}: ${dateValue}`);
        }
      }
    }
  }
  
  // Validate _count is numeric
  if (params._count !== undefined) {
    const count = parseInt(params._count, 10);
    if (isNaN(count) || count < 1 || count > 10000) {
      errors.push(`_count must be a number between 1 and 10000, got: ${params._count}`);
    }
  }
  
  // Validate _sort fields
  if (params._sort) {
    const sortFields = Array.isArray(params._sort) ? params._sort : [params._sort];
    for (const field of sortFields) {
      if (!/^-?[a-zA-Z0-9_-]+$/.test(field)) {
        errors.push(`Invalid _sort field: ${field}`);
      }
    }
  }
  
  return {
    valid: errors.length === 0,
    errors
  };
}

/**
 * Check if value is a valid FHIR date format
 * @param {string} dateStr - Date string to validate
 * @returns {boolean} True if valid
 */
function isValidFHIRDate(dateStr) {
  // Remove FHIR search prefix if present
  const cleanDate = dateStr.replace(/^(eq|ne|gt|lt|ge|le|sa|eb|ap)/, '');
  
  // FHIR date formats: YYYY, YYYY-MM, YYYY-MM-DD, or full ISO datetime
  const dateRegex = /^\d{4}(-\d{2}(-\d{2}(T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})?)?)?)?$/;
  
  return dateRegex.test(cleanDate);
}

/**
 * Build common filter presets
 */
export const FilterPresets = {
  /**
   * Recent observations (last N days)
   */
  recentObservations: (days = 30) => ({
    dateRange: {
      start: new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().split('T')[0]
    }
  }),
  
  /**
   * Active patients only
   */
  activePatients: () => ({
    resourceFilters: {
      Patient: {
        active: 'true'
      }
    }
  }),
  
  /**
   * Modified since date (conditional retrieval)
   */
  modifiedSince: (date) => ({
    modifiedSince: date instanceof Date ? date.toISOString().split('T')[0] : date
  }),
  
  /**
   * Specific observation categories
   */
  observationCategory: (category) => ({
    resourceFilters: {
      Observation: {
        category: category // e.g., 'vital-signs', 'laboratory', 'survey'
      }
    }
  }),
  
  /**
   * Observations with specific LOINC codes
   */
  observationCodes: (codes) => ({
    resourceFilters: {
      Observation: {
        code: Array.isArray(codes) ? codes.join(',') : codes
      }
    }
  })
};

/**
 * Merge multiple filter configurations
 * @param {...object} filters - Filter configurations to merge
 * @returns {object} Merged filter configuration
 */
export function mergeFilters(...filters) {
  const merged = {
    resourceFilters: {}
  };
  
  for (const filter of filters) {
    if (filter.dateRange) {
      merged.dateRange = { ...merged.dateRange, ...filter.dateRange };
    }
    
    if (filter.resourceFilters) {
      for (const [resourceType, resourceFilter] of Object.entries(filter.resourceFilters)) {
        merged.resourceFilters[resourceType] = {
          ...merged.resourceFilters[resourceType],
          ...resourceFilter
        };
      }
    }
    
    if (filter.modifiedSince) {
      merged.modifiedSince = filter.modifiedSince;
    }
    
    if (filter.sort) {
      merged.sort = filter.sort;
    }
    
    if (filter.include) {
      merged.include = Array.isArray(merged.include) 
        ? [...merged.include, filter.include]
        : filter.include;
    }
    
    if (filter.revinclude) {
      merged.revinclude = Array.isArray(merged.revinclude)
        ? [...merged.revinclude, filter.revinclude]
        : filter.revinclude;
    }
  }
  
  return merged;
}

export default {
  buildSearchParams,
  formatDateSearch,
  validateSearchParams,
  FilterPresets,
  mergeFilters
};
