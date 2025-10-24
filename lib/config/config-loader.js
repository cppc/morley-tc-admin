import { readFileSync, readdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { Duration } from 'aws-cdk-lib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/**
 * Load and merge environment-specific configuration
 */
export class ConfigLoader {
  constructor(environment = 'dev') {
    this.environment = environment;
    this.configDir = join(__dirname, '../../config');
  }

  /**
   * Load and merge configuration for the current environment
   * @returns {Object} Merged configuration object
   */
  loadConfig() {
    try {
      // Load base configuration
      const commonConfig = this.loadJsonFile(join(this.configDir, 'common.json'));
      
      // Load environment-specific overrides
      const envConfigPath = join(this.configDir, 'environments', `${this.environment}.json`);
      const envConfig = this.loadJsonFile(envConfigPath);
      
      // Deep merge configurations
      const mergedConfig = this.deepMerge(commonConfig, envConfig);
      
      // Add computed values
      mergedConfig.computed = this.addComputedValues(mergedConfig);
      
      // Validate required fields
      this.validateConfig(mergedConfig);
      
      return mergedConfig;
    } catch (error) {
      throw new Error(`Failed to load configuration for environment '${this.environment}': ${error.message}`);
    }
  }

  /**
   * Load JSON file and handle errors gracefully
   * @param {string} filePath - Path to the JSON file
   * @returns {Object} Parsed JSON object
   */
  loadJsonFile(filePath) {
    try {
      const content = readFileSync(filePath, 'utf8');
      return JSON.parse(content);
    } catch (error) {
      if (error.code === 'ENOENT') {
        console.warn(`Configuration file not found: ${filePath}. Using empty config.`);
        return {};
      }
      throw error;
    }
  }

  /**
   * Deep merge two objects, with source overriding target
   * @param {Object} target - Target object
   * @param {Object} source - Source object (takes precedence)
   * @returns {Object} Merged object
   */
  deepMerge(target, source) {
    const output = { ...target };
    
    for (const key in source) {
      if (source[key] && typeof source[key] === 'object' && !Array.isArray(source[key])) {
        output[key] = this.deepMerge(output[key] || {}, source[key]);
      } else {
        output[key] = source[key];
      }
    }
    
    return output;
  }

  /**
   * Add computed values based on the configuration
   * @param {Object} config - Configuration object
   * @returns {Object} Computed values
   */
  addComputedValues(config) {
    const projectName = config.project?.name || 'morley-tc';
    const prefix = `${projectName}-${this.environment}`;
    
    return {
      prefix,
      environment: this.environment,
      secretName: `morley/${projectName}/${prefix}/api`,
      stackName: `${projectName}-${this.environment}`,
      parameterPaths: {
        pollingFrequency: `/${prefix}/tc-admin/polling-frequency`,
        pollingEnabled: `/${prefix}/tc-admin/polling-enabled`
      }
    };
  }

  /**
   * Validate the merged configuration
   * @param {Object} config - Configuration to validate
   */
  validateConfig(config) {
    const requiredFields = [
      'project.name',
      'auth.passwordPolicy',
      'polling.defaultFrequency'
    ];

    for (const field of requiredFields) {
      if (!this.getNestedValue(config, field)) {
        throw new Error(`Required configuration field missing: ${field}`);
      }
    }

    // Validate duration strings
    try {
      this.parseDuration(config.auth.tokenValidity.accessToken);
      this.parseDuration(config.polling.timeouts.batchWindow);
    } catch (error) {
      throw new Error(`Invalid duration format in configuration: ${error.message}`);
    }
  }

  /**
   * Get nested object value using dot notation
   * @param {Object} obj - Object to search
   * @param {string} path - Dot notation path (e.g., 'auth.passwordPolicy')
   * @returns {*} Value at the path or undefined
   */
  getNestedValue(obj, path) {
    return path.split('.').reduce((current, key) => current?.[key], obj);
  }

  /**
   * Parse duration strings like "1h", "30d", "5m" to CDK Duration objects
   * @param {string} durationStr - Duration string to parse
   * @returns {Duration} CDK Duration object
   */
  parseDuration(durationStr) {
    if (!durationStr || typeof durationStr !== 'string') {
      throw new Error(`Invalid duration: ${durationStr}`);
    }

    const match = durationStr.match(/^(\d+)([smhd])$/);
    if (!match) {
      throw new Error(`Invalid duration format: ${durationStr}. Expected format like '1h', '30m', '5s', '7d'`);
    }
    
    const [, value, unit] = match;
    const num = parseInt(value);
    
    switch (unit) {
      case 's': return Duration.seconds(num);
      case 'm': return Duration.minutes(num);
      case 'h': return Duration.hours(num);
      case 'd': return Duration.days(num);
      default: throw new Error(`Unknown duration unit: ${unit}`);
    }
  }

  /**
   * Parse duration string and return as object for manual Duration creation
   * @param {string} durationStr - Duration string to parse
   * @returns {Object} Object with duration value and unit
   */
  parseDurationObject(durationStr) {
    if (!durationStr || typeof durationStr !== 'string') {
      throw new Error(`Invalid duration: ${durationStr}`);
    }

    const match = durationStr.match(/^(\d+)([smhd])$/);
    if (!match) {
      throw new Error(`Invalid duration format: ${durationStr}. Expected format like '1h', '30m', '5s', '7d'`);
    }
    
    const [, value, unit] = match;
    const num = parseInt(value);
    
    return { value: num, unit };
  }

  /**
   * Get configuration for a specific environment without instantiating the class
   * @param {string} environment - Environment name
   * @returns {Object} Configuration object
   */
  static getConfig(environment) {
    const loader = new ConfigLoader(environment);
    return loader.loadConfig();
  }

  /**
   * List available environments
   * @returns {Array<string>} Array of available environment names
   */
  static getAvailableEnvironments() {
    try {
      const configDir = join(dirname(fileURLToPath(import.meta.url)), '../../config/environments');
      const files = readdirSync(configDir);
      return files
        .filter(file => file.endsWith('.json'))
        .map(file => file.replace('.json', ''));
    } catch (error) {
      console.warn('Could not list available environments:', error.message);
      return ['dev', 'test', 'temp', 'prod']; // fallback
    }
  }
}

export default ConfigLoader;