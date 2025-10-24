/**
 * Centralized Date/Time Utilities for Morley PRIMO System
 *
 * This module provides consistent date/time handling across all Lambda functions
 * to resolve timezone, locale, and formatting issues.
 *
 * DESIGN PRINCIPLES:
 * - All dates stored in ISO 8601 format (UTC)
 * - All FHIR effectiveDateTime values preserved as-is from source
 * - Consistent formatting for display purposes
 * - Timezone-aware processing
 * - Clear separation between storage and display formats
 */

/**
 * Constants for consistent date formatting
 */
export const DATE_FORMATS = {
  ISO_DATETIME: 'YYYY-MM-DDTHH:mm:ss.sssZ',     // Storage format (ISO 8601 UTC)
  ISO_DATE: 'YYYY-MM-DD',                        // Date-only format
  FHIR_DATETIME: 'YYYY-MM-DDTHH:mm:ss.sssZ',    // FHIR standard format
  REPORT_DISPLAY: 'MMM d, yyyy \'at\' h:mm a',  // Report friendly format
  COMPACT_DISPLAY: 'MM/dd/yy HH:mm',            // Table display format
  ASSESSMENT_DISPLAY: 'MM/dd/yyyy HH:mm',       // Assessment display format
  BIRTH_DATE: 'MMM dd, yyyy'                    // Birth date display
};

/**
 * Get current timestamp in UTC as ISO string
 * Use this for all createdAt/updatedAt fields
 * @returns {string} ISO 8601 UTC timestamp
 */
export function getCurrentTimestamp() {
  return new Date().toISOString();
}

/**
 * Parse and validate FHIR effectiveDateTime
 * Preserves original timezone information from FHIR resources
 * @param {string} fhirDateTime - FHIR effectiveDateTime value
 * @returns {string|null} Validated ISO string or null if invalid
 */
export function parseFhirEffectiveDateTime(fhirDateTime) {
  if (!fhirDateTime || typeof fhirDateTime !== 'string') {
    return null;
  }

  try {
    const date = new Date(fhirDateTime);
    if (isNaN(date.getTime())) {
      console.warn(`Invalid FHIR effectiveDateTime: ${fhirDateTime}`);
      return null;
    }

    // Return the date in ISO format, preserving the original timezone intent
    return date.toISOString();
  } catch (error) {
    console.error(`Error parsing FHIR effectiveDateTime: ${fhirDateTime}`, error);
    return null;
  }
}

/**
 * Parse any date input and convert to ISO string
 * Handles various input formats and edge cases
 * @param {string|Date|number} dateInput - Date in various formats
 * @param {boolean} preserveOriginal - If true, return original if already valid ISO
 * @returns {string|null} ISO string or null if invalid
 */
export function parseToIsoString(dateInput, preserveOriginal = false) {
  if (!dateInput) return null;

  // If already a valid ISO string and we want to preserve it
  if (preserveOriginal && typeof dateInput === 'string' && isValidIsoString(dateInput)) {
    return dateInput;
  }

  try {
    let date;

    if (dateInput instanceof Date) {
      date = dateInput;
    } else if (typeof dateInput === 'number') {
      date = new Date(dateInput);
    } else if (typeof dateInput === 'string') {
      // Handle date-only strings (YYYY-MM-DD) by assuming UTC midnight
      if (dateInput.match(/^\d{4}-\d{2}-\d{2}$/)) {
        date = new Date(dateInput + 'T00:00:00.000Z');
      } else {
        date = new Date(dateInput);
      }
    } else {
      return null;
    }

    if (isNaN(date.getTime())) {
      console.warn(`Invalid date input: ${dateInput}`);
      return null;
    }

    return date.toISOString();
  } catch (error) {
    console.error(`Error parsing date: ${dateInput}`, error);
    return null;
  }
}

/**
 * Check if a string is a valid ISO 8601 format
 * @param {string} dateString - String to validate
 * @returns {boolean} True if valid ISO format
 */
export function isValidIsoString(dateString) {
  if (typeof dateString !== 'string') return false;

  try {
    const date = new Date(dateString);
    return !isNaN(date.getTime()) && dateString === date.toISOString();
  } catch {
    return false;
  }
}

/**
 * Format date for report display (e.g., "Apr 9, 2025 at 9:34 AM")
 * @param {string|Date} dateInput - Date to format
 * @returns {string} Formatted date string or empty string if invalid
 */
export function formatForReport(dateInput) {
  const date = parseToDate(dateInput);
  if (!date) return '';

  try {
    // Use toLocaleDateString and toLocaleTimeString for consistent formatting
    const dateOptions = {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      // timeZone: 'UTC' // Always display in UTC to avoid locale issues
    };

    const timeOptions = {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
      timeZone: 'UTC'
    };

    const datePart = date.toLocaleDateString('en-US', dateOptions);
    const timePart = date.toLocaleTimeString('en-US', timeOptions);

    return `${datePart} at ${timePart}`;
  } catch (error) {
    console.error('Error formatting date for report:', error);
    return dateInput?.toString() || '';
  }
}

/**
 * Format date for compact table display (e.g., "04/09/25 09:34")
 * @param {string|Date} dateInput - Date to format
 * @returns {string} Formatted date string or empty string if invalid
 */
export function formatCompact(dateInput) {
  const date = parseToDate(dateInput);
  if (!date) return '';

  try {
    const options = {
      month: '2-digit',
      day: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      // timeZone: 'UTC'
    };

    return date.toLocaleDateString('en-US', options).replace(',', '');
  } catch (error) {
    console.error('Error formatting compact date:', error);
    return dateInput?.toString() || '';
  }
}

/**
 * Format date for assessment display (e.g., "04/09/2025 09:34")
 * @param {string|Date} dateInput - Date to format
 * @returns {string} Formatted date string or empty string if invalid
 */
export function formatForAssessment(dateInput) {
  const date = parseToDate(dateInput);
  if (!date) return '';

  try {
    const options = {
      month: '2-digit',
      day: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      // timeZone: 'UTC'
    };

    return date.toLocaleDateString('en-US', options).replace(',', '');
  } catch (error) {
    console.error('Error formatting assessment date:', error);
    return dateInput?.toString() || '';
  }
}

/**
 * Format birth date (e.g., "Apr 09, 1990")
 * @param {string|Date} dateInput - Birth date to format
 * @returns {string} Formatted birth date or empty string if invalid
 */
export function formatBirthDate(dateInput) {
  const date = parseToDate(dateInput);
  if (!date) return '';

  try {
    const options = {
      month: 'short',
      day: '2-digit',
      year: 'numeric',
      timeZone: 'UTC'
    };

    return date.toLocaleDateString('en-US', options);
  } catch (error) {
    console.error('Error formatting birth date:', error);
    return dateInput?.toString() || '';
  }
}

/**
 * Format date for ThoroughCare FHIR API (date-only format)
 * @param {string|Date} dateInput - Date to format
 * @returns {string} YYYY-MM-DD format or empty string if invalid
 */
export function formatForFhirApi(dateInput) {
  const date = parseToDate(dateInput);
  if (!date) return '';

  try {
    return date.toISOString().split('T')[0];
  } catch (error) {
    console.error('Error formatting date for FHIR API:', error);
    return '';
  }
}

/**
 * Helper function to convert various inputs to Date object
 * @param {string|Date|number} dateInput - Input to convert
 * @returns {Date|null} Date object or null if invalid
 */
function parseToDate(dateInput) {
  if (!dateInput) return null;

  if (dateInput instanceof Date) {
    return isNaN(dateInput.getTime()) ? null : dateInput;
  }

  try {
    let date;

    if (typeof dateInput === 'number') {
      date = new Date(dateInput);
    } else if (typeof dateInput === 'string') {
      // Handle date-only strings
      if (dateInput.match(/^\d{4}-\d{2}-\d{2}$/)) {
        date = new Date(dateInput + 'T00:00:00.000Z');
      } else {
        date = new Date(dateInput);
      }
    } else {
      return null;
    }

    return isNaN(date.getTime()) ? null : date;
  } catch (error) {
    return null;
  }
}

/**
 * Compare two timestamps to determine which is newer
 * @param {string} timestamp1 - First timestamp
 * @param {string} timestamp2 - Second timestamp
 * @returns {number} Positive if timestamp1 is newer, negative if timestamp2 is newer, 0 if equal
 */
export function compareTimestamps(timestamp1, timestamp2) {
  const date1 = parseToDate(timestamp1);
  const date2 = parseToDate(timestamp2);

  if (!date1 && !date2) return 0;
  if (!date1) return -1;
  if (!date2) return 1;

  return date1.getTime() - date2.getTime();
}

/**
 * Check if a timestamp is newer than a reference timestamp
 * @param {string} timestamp - Timestamp to check
 * @param {string} referenceTimestamp - Reference timestamp
 * @returns {boolean} True if timestamp is newer
 */
export function isNewerThan(timestamp, referenceTimestamp) {
  return compareTimestamps(timestamp, referenceTimestamp) > 0;
}

/**
 * Get age from birth date
 * @param {string|Date} birthDate - Birth date
 * @param {string|Date} [referenceDate] - Reference date (defaults to now)
 * @returns {number|null} Age in years or null if invalid input
 */
export function calculateAge(birthDate, referenceDate = null) {
  const birth = parseToDate(birthDate);
  if (!birth) return null;

  const reference = referenceDate ? parseToDate(referenceDate) : new Date();
  if (!reference) return null;

  let age = reference.getFullYear() - birth.getFullYear();
  const monthDiff = reference.getMonth() - birth.getMonth();

  if (monthDiff < 0 || (monthDiff === 0 && reference.getDate() < birth.getDate())) {
    age--;
  }

  return age;
}

/**
 * Create a timestamp record for database operations
 * @param {Object} existingRecord - Existing record (for updatedAt)
 * @returns {Object} Object with createdAt and/or updatedAt
 */
export function createTimestampRecord(existingRecord = null) {
  const now = getCurrentTimestamp();

  if (existingRecord) {
    return {
      createdAt: existingRecord.createdAt || now,
      updatedAt: now
    };
  } else {
    return {
      createdAt: now,
      updatedAt: now
    };
  }
}

/**
 * Validate and normalize observation timestamp from FHIR effectiveDateTime
 * @param {Object} observation - FHIR Observation resource
 * @returns {string|null} Normalized timestamp or null if invalid
 */
export function extractObservationTimestamp(observation) {
  if (!observation) return null;

  // Try effectiveDateTime first (preferred)
  if (observation.effectiveDateTime) {
    return parseFhirEffectiveDateTime(observation.effectiveDateTime);
  }

  // Fall back to effectivePeriod.start if available
  if (observation.effectivePeriod?.start) {
    return parseFhirEffectiveDateTime(observation.effectivePeriod.start);
  }

  // Last resort: use current timestamp with warning
  console.warn('No effectiveDateTime found in observation, using current timestamp', {
    observationId: observation.id,
    resourceType: observation.resourceType
  });

  return getCurrentTimestamp();
}

// Export all formatting functions as a namespace for easy importing
export const formatters = {
  report: formatForReport,
  compact: formatCompact,
  assessment: formatForAssessment,
  birthDate: formatBirthDate,
  fhirApi: formatForFhirApi
};

// Export validation functions
export const validators = {
  isValidIso: isValidIsoString,
  compareTimestamps,
  isNewerThan
};

// Export parsing functions
export const parsers = {
  fhirEffectiveDateTime: parseFhirEffectiveDateTime,
  toIsoString: parseToIsoString,
  extractObservationTimestamp
};
