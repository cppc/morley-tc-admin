import { readFileSync, writeFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { homedir } from 'os';
import { mkdir } from 'fs/promises';

export class ConfigManager {
  constructor() {
    this.configDir = join(homedir(), '.tc-debug');
    this.configFile = join(this.configDir, 'config.json');
    this.historyFile = join(this.configDir, 'history.json');
    
    this._config = null;
    this._history = null;
  }

  async init() {
    // Ensure config directory exists
    try {
      await mkdir(this.configDir, { recursive: true });
    } catch (error) {
      // Directory might already exist
    }

    // Load existing config or create default
    this.loadConfig();
    this.loadHistory();
  }

  loadConfig() {
    const defaultConfig = {
      default: {
        project: 'primo-tc',
        env: 'dev',
        region: 'us-east-1',
        profile: 'default'
      },
      environments: {
        dev: {
          stackName: 'morley-tc-dev',
          region: 'us-east-1'
        },
        test: {
          stackName: 'morley-tc-test',
          region: 'us-east-1'
        },
        prod: {
          stackName: 'morley-tc-prod',
          region: 'us-east-1'
        }
      }
    };

    if (existsSync(this.configFile)) {
      try {
        const configData = readFileSync(this.configFile, 'utf8');
        this._config = { ...defaultConfig, ...JSON.parse(configData) };
      } catch (error) {
        console.warn('Warning: Could not load config, using defaults');
        this._config = defaultConfig;
      }
    } else {
      this._config = defaultConfig;
      this.saveConfig();
    }
  }

  loadHistory() {
    const defaultHistory = {
      lastPatientId: null,
      lastQueueUsed: null,
      commonCommands: [],
      recentExecutions: []
    };

    if (existsSync(this.historyFile)) {
      try {
        const historyData = readFileSync(this.historyFile, 'utf8');
        this._history = { ...defaultHistory, ...JSON.parse(historyData) };
      } catch (error) {
        console.warn('Warning: Could not load history, using defaults');
        this._history = defaultHistory;
      }
    } else {
      this._history = defaultHistory;
    }
  }

  saveConfig() {
    try {
      writeFileSync(this.configFile, JSON.stringify(this._config, null, 2));
    } catch (error) {
      console.error('Error saving config:', error.message);
    }
  }

  saveHistory() {
    try {
      writeFileSync(this.historyFile, JSON.stringify(this._history, null, 2));
    } catch (error) {
      console.error('Error saving history:', error.message);
    }
  }

  get(key, defaultValue = null) {
    const keys = key.split('.');
    let value = this._config;
    
    for (const k of keys) {
      if (value && typeof value === 'object' && k in value) {
        value = value[k];
      } else {
        return defaultValue;
      }
    }
    
    return value;
  }

  set(key, value) {
    const keys = key.split('.');
    let current = this._config;
    
    for (let i = 0; i < keys.length - 1; i++) {
      const k = keys[i];
      if (!current[k] || typeof current[k] !== 'object') {
        current[k] = {};
      }
      current = current[k];
    }
    
    current[keys[keys.length - 1]] = value;
    this.saveConfig();
  }

  getAll() {
    return { ...this._config };
  }

  getCurrentEnvironment() {
    const project = this.get('default.project');
    const env = this.get('default.env');
    const region = this.get('default.region');
    const profile = this.get('default.profile');
    
    const envConfig = this.get(`environments.${env}`, {});
    
    return {
      project,
      env,
      region,
      profile,
      stackName: envConfig.stackName || `${project}-${env}`,
      ...envConfig
    };
  }

  setEnvironment(env) {
    this.set('default.env', env);
  }

  setProject(project) {
    this.set('default.project', project);
  }

  // History management
  addToHistory(command, args, result) {
    const entry = {
      command,
      args,
      timestamp: new Date().toISOString(),
      success: result.success !== false
    };

    this._history.recentExecutions = this._history.recentExecutions || [];
    this._history.recentExecutions.unshift(entry);
    
    // Keep only last 50 entries
    if (this._history.recentExecutions.length > 50) {
      this._history.recentExecutions = this._history.recentExecutions.slice(0, 50);
    }

    // Update last used values
    if (command === 'data' && args.length > 0) {
      this._history.lastPatientId = args[0];
    }
    if (command === 'queue' && args.length > 0) {
      this._history.lastQueueUsed = args[0];
    }

    this.saveHistory();
  }

  getHistory(command = null) {
    if (command) {
      return this._history.recentExecutions?.filter(entry => entry.command === command) || [];
    }
    return this._history.recentExecutions || [];
  }

  getLastPatientId() {
    return this._history.lastPatientId;
  }

  getLastQueue() {
    return this._history.lastQueueUsed;
  }

  reset() {
    this.loadConfig();
    this.saveConfig();
    console.log('Configuration reset to defaults');
  }

  show() {
    const current = this.getCurrentEnvironment();
    console.log('Current Configuration:');
    console.log('  Project:', current.project);
    console.log('  Environment:', current.env);
    console.log('  Region:', current.region);
    console.log('  Profile:', current.profile);
    console.log('  Stack Name:', current.stackName);
    
    if (this._history.lastPatientId) {
      console.log('  Last Patient ID:', this._history.lastPatientId);
    }
    if (this._history.lastQueueUsed) {
      console.log('  Last Queue:', this._history.lastQueueUsed);
    }
  }
}

export default ConfigManager;