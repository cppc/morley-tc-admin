import {DynamoDBClient} from '@aws-sdk/client-dynamodb';
import {DynamoDBDocumentClient, GetCommand, QueryCommand, BatchGetCommand, ScanCommand} from '@aws-sdk/lib-dynamodb';
import lodash from 'lodash';

const {flatten} = lodash;
// System mappings for URL to short name conversion
export const SYSTEM_MAPPINGS = {
  // Primary systems
  'http://loinc.org': 'loinc',
  'http://snomed.info/sct': 'snomed',
  'http://hl7.org/fhir/sid/icd-10-cm': 'icd10cm',
  'http://hl7.org/fhir/sid/icd-10-pcs': 'icd10pcs',
  'http://www.nlm.nih.gov/research/umls/rxnorm': 'rxnorm',
  'http://www.ama-assn.org/go/cpt': 'cpt',

  // HL7 systems
  'http://terminology.hl7.org/CodeSystem/v2-0001': 'hl7-v2-0001',
  'http://terminology.hl7.org/CodeSystem/v2-0203': 'hl7-v2-0203',
  'http://terminology.hl7.org/CodeSystem/observation-category': 'hl7-obs-cat',
  'http://terminology.hl7.org/CodeSystem/data-absent-reason': 'hl7-absent-reason',
  'http://terminology.hl7.org/CodeSystem/condition-clinical': 'hl7-condition-clinical',
  'http://terminology.hl7.org/CodeSystem/observation-interpretation': 'hl7-obs-interp',
  'http://terminology.hl7.org/CodeSystem/referencerange-meaning': 'hl7-ref-meaning',
  'http://unitsofmeasure.org': 'ucum',
  'http://terminology.hl7.org/CodeSystem/v3-ActCode': 'hl7-v3-act',
  'http://terminology.hl7.org/CodeSystem/v3-RoleCode': 'hl7-v3-role',

  // ThoroughCare
  'https://api.secure.thoroughcare.com/v1/code_systems/measurement_types': 'tc'
};

export const REVERSE_SYSTEM_MAPPINGS = Object.fromEntries(
  Object.entries(SYSTEM_MAPPINGS).map(([k, v]) => [v, k])
);

// Code categories for organization
export const CODE_CATEGORIES = {
  // Clinical measurements
  'lab': ['chemistry', 'hematology', 'microbiology', 'immunology', 'molecular'],
  'vital-signs': ['cardiology', 'respiratory', 'temperature', 'anthropometric'],
  'imaging': ['radiology', 'ultrasound', 'mri', 'ct'],

  // Administrative
  'administrative': ['identifiers', 'contact-roles', 'addresses', 'demographics'],
  'workflow': ['statuses', 'priorities', 'actions'],

  // Clinical context
  'conditions': ['clinical-status', 'verification-status', 'severity'],
  'observations': ['categories', 'interpretations', 'methods'],

  // Medications
  'medications': ['ingredients', 'dose-forms', 'routes', 'frequencies'],

  // Units and measures
  'units': ['length', 'mass', 'time', 'volume', 'concentration', 'pressure'],

  // Questionnaires
  'surveys': ['mental-health', 'quality-of-life', 'pain-scales', 'functional-status']
};

export const commonPanels = [
  {system: 'http://loinc.org', code: '51990-0'}, // Basic metabolic panel
  {system: 'http://loinc.org', code: '24323-8'}, // Comprehensive metabolic panel
  {system: 'http://loinc.org', code: '57698-3'}, // Lipid panel
  {system: 'http://loinc.org', code: '58410-2'}, // Complete blood count
];

export class HealthcareCodesService {
  constructor(tableName, region = 'us-east-1') {
    // Initialize DynamoDB client with optimized connection settings for Lambda
    this.client = new DynamoDBClient({
      region,
      maxAttempts: 3,
      requestHandler: {
        // Configure connection pool to handle concurrent requests
        connectionTimeout: 3000,
        requestTimeout: 5000,
      }
    });
    this.dynamodb = DynamoDBDocumentClient.from(this.client, {
      marshallOptions: {
        removeUndefinedValues: true,
        convertEmptyValues: false
      }
    });
    this.tableName = tableName;

    // In-memory cache - will persist across Lambda invocations in same execution context
    this.cache = new Map();
    this.cacheExpiry = new Map();
    this.panelCache = null;
    this.cacheTTL = 5 * 60 * 1000; // 5 minutes
  }

  // Helper methods
  getSystemShort(system) {
    return SYSTEM_MAPPINGS[system] || system;
  }

  getSystemFull(systemShort) {
    return REVERSE_SYSTEM_MAPPINGS[systemShort] || systemShort;
  }

  buildPK(system, code) {
    const systemShort = this.getSystemShort(system);
    return `${systemShort}#${code}`;
  }

  isCacheValid(key) {
    const expiry = this.cacheExpiry.get(key);
    return expiry ? Date.now() < expiry : false;
  }

  setCache(key, value) {
    this.cache.set(key, value);
    this.cacheExpiry.set(key, Date.now() + this.cacheTTL);
  }

  // Core lookup methods

  /**
   * Get a specific code by system and code
   * @param {string} system - The code system URL
   * @param {string} code - The code value
   * @returns {Promise<Object|null>} Healthcare code object or null
   */
  async getCode(system, code) {
    const cacheKey = `${system}#${code}`;

    // Check cache first
    if (this.isCacheValid(cacheKey)) {
      return this.cache.get(cacheKey) || null;
    }

    const PK = this.buildPK(system, code);

    try {
      const command = new GetCommand({
        TableName: this.tableName,
        Key: {PK, SK: 'CODE'}
      });

      const result = await this.dynamodb.send(command);
      const item = result.Item;

      if (item) {
        this.setCache(cacheKey, item);
      }

      return item || null;
    } catch (error) {
      console.error('Error getting code:', error);
      throw error;
    }
  }

  /**
   * Search codes by component name
   * @param {string} component - Component to search for
   * @param {number} limit - Maximum results to return
   * @returns {Promise<Array>} Array of healthcare codes
   */
  async searchByComponent(component, limit = 50) {
    const normalizedComponent = component.toLowerCase().trim();

    try {
      const command = new QueryCommand({
        TableName: this.tableName,
        IndexName: 'GSI1',
        KeyConditionExpression: 'GSI1PK = :pk',
        ExpressionAttributeValues: {
          ':pk': `COMPONENT#${normalizedComponent}`
        },
        Limit: limit
      });

      const result = await this.dynamodb.send(command);
      return result.Items || [];
    } catch (error) {
      console.error('Error searching by component:', error);
      throw error;
    }
  }

  /**
   * Search codes by display name prefix
   * @param {string} prefix - Display name prefix to search
   * @param {number} limit - Maximum results to return
   * @returns {Promise<Array>} Array of healthcare codes
   */
  async searchByDisplayPrefix(prefix, limit = 50) {
    const normalizedPrefix = prefix.toLowerCase().substring(0, 3);

    try {
      const command = new QueryCommand({
        TableName: this.tableName,
        IndexName: 'GSI1',
        KeyConditionExpression: 'GSI1PK = :pk',
        ExpressionAttributeValues: {
          ':pk': `DISPLAY#${normalizedPrefix}`
        },
        Limit: limit
      });

      const result = await this.dynamodb.send(command);
      return result.Items || [];
    } catch (error) {
      console.error('Error searching by display prefix:', error);
      throw error;
    }
  }

  /**
   * Browse codes by category
   * @param {string} classType - Class type (e.g., 'lab', 'vital-signs')
   * @param {string} category - Category within the class
   * @param {number} limit - Maximum results to return
   * @returns {Promise<Array>} Array of healthcare codes
   */
  async browseByCategory(classType, category, limit = 100) {
    try {
      const command = new QueryCommand({
        TableName: this.tableName,
        IndexName: 'GSI2',
        KeyConditionExpression: 'GSI2PK = :pk',
        ExpressionAttributeValues: {
          ':pk': `${classType}#${category}`
        },
        Limit: limit
      });

      const result = await this.dynamodb.send(command);
      return result.Items || [];
    } catch (error) {
      console.error('Error browsing by category:', error);
      throw error;
    }
  }

  async buildPanelCache() {
    const panels = await this.batchGetCodes(commonPanels);
    const panelMembers = await Promise.all(
      panels.map(async p => {
        const members = await this.getPanelMembers(p.system, p.code)
        // console.debug("Raw members", members);
        return members.map(member => ({
          panel: `${p.system}#${p.code}`,
          member: `${member.system}#${member.code}`,
        }));
      }));
    // console.debug("Members:", panelMembers)
    this.panelCache = flatten(panelMembers).reduce((acc, cur) => {
      // console.debug(cur);
      acc[cur.member] = cur.panel;
      return acc;
    }, {})
  }

  async getPanel(system, code) {
    if (!this.panelCache) {
      await this.buildPanelCache()
    }
    // console.debug("getPanel:", this.panelCache, this.panelCache[`${system}#${code}`])
    return this.panelCache[`${system}#${code}`];
  }

  /**
   * Get panel members
   * @param {string} system - Panel code system
   * @param {string} panelCode - Panel code
   * @returns {Promise<Array>} Array of member codes
   */
  async getPanelMembers(system, panelCode) {
    const systemShort = this.getSystemShort(system);

    // console.debug("Get panel members:", system, panelCode, systemShort);

    try {
      const command = new QueryCommand({
        TableName: this.tableName,
        IndexName: 'GSI3',
        KeyConditionExpression: 'GSI3PK = :pk',
        ExpressionAttributeValues: {
          ':pk': `PANEL#${systemShort}#${panelCode}`
        }
      });

      // console.debug("Get panel members command:", command);

      const result = await this.dynamodb.send(command);
      const relationshipItems = result.Items || [];
      // console.debug("Get panel members result:", result);

      // Get the actual code details for each member
      const memberRequests = relationshipItems.map(rel => ({
        system: this.getSystemFull(rel.child_system),
        code: rel.child_code
      }));
      // console.debug("Get panel members requests:", memberRequests);

      if (memberRequests.length === 0) return [];

      const members = await this.batchGetCodes(memberRequests);
      return members.filter(m => m !== null);
    } catch (error) {
      console.error('Error getting panel members:', error);
      throw error;
    }
  }

  /**
   * Browse all codes in a system
   * @param {string} system - Code system URL
   * @param {number} limit - Maximum results to return
   * @param {Object} exclusiveStartKey - Pagination key
   * @returns {Promise<Object>} Object with codes array and lastEvaluatedKey
   */
  async browseSystem(system, limit = 100, exclusiveStartKey = null) {
    const systemShort = this.getSystemShort(system);

    try {
      const params = {
        TableName: this.tableName,
        IndexName: 'GSI4',
        KeyConditionExpression: 'GSI4PK = :pk',
        ExpressionAttributeValues: {
          ':pk': `SYSTEM#${systemShort}`
        },
        Limit: limit
      };

      if (exclusiveStartKey) {
        params.ExclusiveStartKey = exclusiveStartKey;
      }

      const command = new QueryCommand(params);
      const result = await this.dynamodb.send(command);

      return {
        codes: result.Items || [],
        lastEvaluatedKey: result.LastEvaluatedKey
      };
    } catch (error) {
      console.error('Error browsing system:', error);
      throw error;
    }
  }

  /**
   * Get vital signs codes specifically
   * @returns {Promise<Array>} Array of vital signs codes
   */
  async getVitalSignsCodes() {
    try {
      const [cardio, respiratory, temperature, anthropometric] = await Promise.all([
        this.browseByCategory('vital-signs', 'cardiology'),
        this.browseByCategory('vital-signs', 'respiratory'),
        this.browseByCategory('vital-signs', 'temperature'),
        this.browseByCategory('vital-signs', 'anthropometric')
      ]);

      return [...cardio, ...respiratory, ...temperature, ...anthropometric];
    } catch (error) {
      console.error('Error getting vital signs codes:', error);
      throw error;
    }
  }

  /**
   * Get lab codes by chemistry category
   * @param {string} category - Lab category
   * @returns {Promise<Array>} Array of lab codes
   */
  async getLabCodesByCategory(category) {
    return this.browseByCategory('lab', category);
  }

  /**
   * Get UCUM units for a specific dimension
   * @param {string} dimension - Unit dimension (optional)
   * @returns {Promise<Array>} Array of UCUM unit codes
   */
  async getUCUMUnits(dimension = null) {
    if (dimension) {
      try {
        const command = new QueryCommand({
          TableName: this.tableName,
          IndexName: 'GSI2',
          KeyConditionExpression: 'GSI2PK = :pk',
          ExpressionAttributeValues: {
            ':pk': `units#${dimension}`
          }
        });

        const result = await this.dynamodb.send(command);
        return result.Items || [];
      } catch (error) {
        console.error('Error getting UCUM units by dimension:', error);
        throw error;
      }
    } else {
      return this.browseByCategory('units', 'all');
    }
  }

  /**
   * Batch get multiple codes
   * @param {Array} requests - Array of {system, code} objects
   * @returns {Promise<Array>} Array of healthcare codes
   */
  async batchGetCodes(requests) {
    if (requests.length === 0) return [];

    // Check cache first
    const uncachedRequests = [];
    const cachedResults = [];

    for (const req of requests) {
      const cacheKey = `${req.system}#${req.code}`;
      if (this.isCacheValid(cacheKey)) {
        const cached = this.cache.get(cacheKey);
        if (cached) cachedResults.push(cached);
      } else {
        uncachedRequests.push(req);
      }
    }

    if (uncachedRequests.length === 0) {
      return cachedResults;
    }

    // DynamoDB batch get limit is 100 items
    const batches = [];
    for (let i = 0; i < uncachedRequests.length; i += 100) {
      batches.push(uncachedRequests.slice(i, i + 100));
    }

    const allItems = [];

    for (const batch of batches) {
      const keys = batch.map(req => ({
        PK: this.buildPK(req.system, req.code),
        SK: 'CODE'
      }));

      try {
        const command = new BatchGetCommand({
          RequestItems: {
            [this.tableName]: {
              Keys: keys
            }
          }
        });

        const result = await this.dynamodb.send(command);
        const items = result.Responses?.[this.tableName] || [];

        // Cache the results
        items.forEach(item => {
          const cacheKey = `${item.system}#${item.code}`;
          this.setCache(cacheKey, item);
        });

        allItems.push(...items);
      } catch (error) {
        console.error('Error batch getting codes:', error);
        throw error;
      }
    }

    return [...cachedResults, ...allItems];
  }

  /**
   * Full text search (fallback - expensive operation)
   * @param {string} searchTerm - Term to search for
   * @param {number} limit - Maximum results to return
   * @returns {Promise<Array>} Array of healthcare codes
   */
  async fullTextSearch(searchTerm, limit = 20) {
    const normalizedTerm = searchTerm.toLowerCase();

    try {
      const command = new ScanCommand({
        TableName: this.tableName,
        FilterExpression: 'contains(#display, :term) OR contains(#component, :term)',
        ExpressionAttributeNames: {
          '#display': 'display',
          '#component': 'component'
        },
        ExpressionAttributeValues: {
          ':term': normalizedTerm
        },
        Limit: limit
      });

      const result = await this.dynamodb.send(command);
      return result.Items || [];
    } catch (error) {
      console.error('Error in full text search:', error);
      throw error;
    }
  }

  /**
   * Clear cache (useful for testing or memory management)
   */
  clearCache() {
    this.cache.clear();
    this.cacheExpiry.clear();
  }
}

// Convenience class for common operations
export class HealthcareCodesHelpers {
  constructor(service) {
    this.service = service;
  }

  /**
   * Get common vital signs codes
   * @returns {Promise<Array>} Array of common vital signs codes
   */
  async getCommonVitalSigns() {
    const commonCodes = [
      {system: 'http://loinc.org', code: '8867-4'}, // Heart rate
      {system: 'http://loinc.org', code: '8480-6'}, // Systolic BP
      {system: 'http://loinc.org', code: '8462-4'}, // Diastolic BP
      {system: 'http://loinc.org', code: '9279-1'}, // Respiratory rate
      {system: 'http://loinc.org', code: '8310-5'}, // Body temperature
      {system: 'http://loinc.org', code: '29463-7'}, // Body weight
      {system: 'http://loinc.org', code: '8302-2'}, // Body height
      {system: 'http://loinc.org', code: '39156-5'}, // BMI
    ];

    return this.service.batchGetCodes(commonCodes);
  }

  /**
   * Get common lab chemistry codes
   * @returns {Promise<Array>} Array of common chemistry codes
   */
  async getCommonLabChemistry() {
    const commonCodes = [
      {system: 'http://loinc.org', code: '2339-0'}, // Glucose
      {system: 'http://loinc.org', code: '6299-2'}, // BUN
      {system: 'http://loinc.org', code: '38483-4'}, // Creatinine
      {system: 'http://loinc.org', code: '2160-0'}, // Creatinine
      {system: 'http://loinc.org', code: '2947-0'}, // Sodium
      {system: 'http://loinc.org', code: '2823-3'}, // Potassium
      {system: 'http://loinc.org', code: '2075-0'}, // Chloride
    ];

    return this.service.batchGetCodes(commonCodes);
  }

  /**
   * Get observation categories from HL7
   * @returns {Promise<Array>} Array of HL7 observation categories
   */
  async getObservationCategories() {
    const result = await this.service.browseSystem('http://terminology.hl7.org/CodeSystem/observation-category');
    return result.codes;
  }

  /**
   * Get interpretation codes for lab results
   * @returns {Promise<Array>} Array of HL7 interpretation codes
   */
  async getInterpretationCodes() {
    const result = await this.service.browseSystem('http://terminology.hl7.org/CodeSystem/observation-interpretation');
    return result.codes;
  }

  /**
   * Get common LOINC panels
   * @returns {Promise<Array>} Array of common LOINC panels
   */
  async getCommonPanels() {
    return this.service.batchGetCodes(commonPanels);
  }
}

// Lambda-optimized factory function
export function createHealthcareCodesService(tableName, region) {
  return new HealthcareCodesService(tableName, region);
}

export function createHealthcareCodesHelpers(service) {
  return new HealthcareCodesHelpers(service);
}
