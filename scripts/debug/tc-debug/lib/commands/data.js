import { 
  GetItemCommand,
  DeleteItemCommand,
  PutItemCommand,
  QueryCommand,
  ScanCommand,
  DescribeTableCommand
} from '@aws-sdk/client-dynamodb';
import { marshall, unmarshall } from '@aws-sdk/util-dynamodb';
import { readFileSync } from 'fs';
import chalk from 'chalk';
import { table } from 'table';

export class DataCommands {
  constructor(awsServices, config) {
    this.aws = awsServices;
    this.config = config;
  }

  async get(pk, sk = null, options = {}) {
    const { tableName } = options;
    const env = this.config.getCurrentEnvironment();
    const finalTableName = tableName || await this._getTableName('PatientRecordTable');

    console.log(chalk.blue(`🔍 Getting item from table: ${finalTableName}`));
    console.log(`   PK: ${pk}`);
    if (sk) console.log(`   SK: ${sk}`);

    try {
      const key = { PK: { S: pk } };
      if (sk) {
        key.SK = { S: sk };
      }

      const response = await this.aws.dynamodb.send(
        new GetItemCommand({
          TableName: finalTableName,
          Key: key
        })
      );

      if (response.Item) {
        const item = unmarshall(response.Item);
        console.log(chalk.green('✅ Item found:'));
        console.log(JSON.stringify(item, null, 2));
        
        // Store this patient ID for future reference
        this.config.addToHistory('data', [pk, sk].filter(Boolean), { success: true });
        
        return { success: true, item };
      } else {
        console.log(chalk.yellow('⚠️  Item not found'));
        return { success: false, error: 'Item not found' };
      }
    } catch (error) {
      console.error(chalk.red(`❌ Error retrieving item: ${error.message}`));
      return { success: false, error: error.message };
    }
  }

  async delete(pk, sk = null, options = {}) {
    const { tableName, force = false } = options;
    const env = this.config.getCurrentEnvironment();
    const finalTableName = tableName || await this._getTableName('PatientRecordTable');

    if (!force) {
      console.log(chalk.yellow('⚠️  WARNING: This will permanently delete the item'));
      console.log(`   Table: ${finalTableName}`);
      console.log(`   PK: ${pk}`);
      if (sk) console.log(`   SK: ${sk}`);
      console.log('');
      console.log('   Use --force flag to confirm deletion.');
      return { success: false, error: 'Confirmation required' };
    }

    console.log(chalk.red(`🗑️  Deleting item from table: ${finalTableName}`));
    console.log(`   PK: ${pk}`);
    if (sk) console.log(`   SK: ${sk}`);

    try {
      const key = { PK: { S: pk } };
      if (sk) {
        key.SK = { S: sk };
      }

      await this.aws.dynamodb.send(
        new DeleteItemCommand({
          TableName: finalTableName,
          Key: key
        })
      );

      console.log(chalk.green('✅ Item deleted successfully'));
      
      // Store this action in history
      this.config.addToHistory('data', [pk, sk].filter(Boolean), { success: true });
      
      return { success: true };
    } catch (error) {
      console.error(chalk.red(`❌ Error deleting item: ${error.message}`));
      return { success: false, error: error.message };
    }
  }

  async create(data, options = {}) {
    const { tableName, file } = options;
    const env = this.config.getCurrentEnvironment();
    const finalTableName = tableName || await this._getTableName('PatientRecordTable');

    let itemData;
    
    // Handle file input
    if (file) {
      try {
        const fileContent = readFileSync(file, 'utf8');
        itemData = JSON.parse(fileContent);
      } catch (error) {
        console.error(chalk.red(`❌ Error reading file: ${error.message}`));
        return { success: false, error: error.message };
      }
    } else if (typeof data === 'string') {
      try {
        itemData = JSON.parse(data);
      } catch (error) {
        console.error(chalk.red(`❌ Error parsing JSON data: ${error.message}`));
        return { success: false, error: error.message };
      }
    } else {
      itemData = data;
    }

    console.log(chalk.blue(`📝 Creating item in table: ${finalTableName}`));
    console.log('   Data:');
    console.log(JSON.stringify(itemData, null, 2));

    try {
      await this.aws.dynamodb.send(
        new PutItemCommand({
          TableName: finalTableName,
          Item: marshall(itemData)
        })
      );

      console.log(chalk.green('✅ Item created successfully'));
      
      // Store this action in history
      if (itemData.PK) {
        this.config.addToHistory('data', [itemData.PK, itemData.SK].filter(Boolean), { success: true });
      }
      
      return { success: true, item: itemData };
    } catch (error) {
      console.error(chalk.red(`❌ Error creating item: ${error.message}`));
      return { success: false, error: error.message };
    }
  }

  async query(expression, options = {}) {
    const { tableName, limit = 20, index } = options;
    const env = this.config.getCurrentEnvironment();
    const finalTableName = tableName || await this._getTableName('PatientRecordTable');

    console.log(chalk.blue(`🔍 Querying table: ${finalTableName}`));
    console.log(`   Expression: ${expression}`);
    if (index) console.log(`   Index: ${index}`);

    try {
      const params = {
        TableName: finalTableName,
        KeyConditionExpression: expression,
        Limit: limit
      };

      if (index) {
        params.IndexName = index;
      }

      const response = await this.aws.dynamodb.send(new QueryCommand(params));

      if (response.Items && response.Items.length > 0) {
        const items = response.Items.map(item => unmarshall(item));
        
        console.log(chalk.green(`✅ Found ${items.length} items:`));
        
        // Display items in a table format
        this._displayItems(items);
        
        return { success: true, items, count: response.Count };
      } else {
        console.log(chalk.yellow('⚠️  No items found'));
        return { success: true, items: [], count: 0 };
      }
    } catch (error) {
      console.error(chalk.red(`❌ Error querying table: ${error.message}`));
      return { success: false, error: error.message };
    }
  }

  async scan(options = {}) {
    const { tableName, limit = 20, filter } = options;
    const env = this.config.getCurrentEnvironment();
    const finalTableName = tableName || await this._getTableName('PatientRecordTable');

    console.log(chalk.blue(`🔍 Scanning table: ${finalTableName}`));
    if (filter) console.log(`   Filter: ${filter}`);
    console.log(`   Limit: ${limit}`);

    try {
      const params = {
        TableName: finalTableName,
        Limit: limit
      };

      if (filter) {
        params.FilterExpression = filter;
      }

      const response = await this.aws.dynamodb.send(new ScanCommand(params));

      if (response.Items && response.Items.length > 0) {
        const items = response.Items.map(item => unmarshall(item));
        
        console.log(chalk.green(`✅ Found ${items.length} items:`));
        
        // Display items in a table format
        this._displayItems(items);
        
        return { success: true, items, count: response.Count, scannedCount: response.ScannedCount };
      } else {
        console.log(chalk.yellow('⚠️  No items found'));
        return { success: true, items: [], count: 0 };
      }
    } catch (error) {
      console.error(chalk.red(`❌ Error scanning table: ${error.message}`));
      return { success: false, error: error.message };
    }
  }

  async describe(options = {}) {
    const { tableName } = options;
    const env = this.config.getCurrentEnvironment();
    const finalTableName = tableName || await this._getTableName('PatientRecordTable');

    console.log(chalk.blue(`📊 Table Description: ${finalTableName}`));

    try {
      const response = await this.aws.dynamodb.send(
        new DescribeTableCommand({
          TableName: finalTableName
        })
      );

      const tableDesc = response.Table;
      
      console.log(`   Status: ${this._formatTableStatus(tableDesc.TableStatus)}`);
      console.log(`   Created: ${tableDesc.CreationDateTime}`);
      console.log(`   Item Count: ${tableDesc.ItemCount}`);
      console.log(`   Size: ${this._formatBytes(tableDesc.TableSizeBytes)}`);
      
      // Key schema
      console.log('   Key Schema:');
      tableDesc.KeySchema.forEach(key => {
        console.log(`     ${key.AttributeName} (${key.KeyType})`);
      });

      // Attribute definitions
      console.log('   Attributes:');
      tableDesc.AttributeDefinitions.forEach(attr => {
        console.log(`     ${attr.AttributeName}: ${attr.AttributeType}`);
      });

      // Global Secondary Indexes
      if (tableDesc.GlobalSecondaryIndexes) {
        console.log('   Global Secondary Indexes:');
        tableDesc.GlobalSecondaryIndexes.forEach(gsi => {
          console.log(`     ${gsi.IndexName} (${gsi.IndexStatus})`);
          gsi.KeySchema.forEach(key => {
            console.log(`       ${key.AttributeName} (${key.KeyType})`);
          });
        });
      }

      return { success: true, table: tableDesc };
    } catch (error) {
      console.error(chalk.red(`❌ Error describing table: ${error.message}`));
      return { success: false, error: error.message };
    }
  }

  async _getTableName(outputKey = 'PatientRecordTable') {
    const env = this.config.getCurrentEnvironment();
    
    try {
      // Get table name from CloudFormation outputs
      const stackCommands = await import('./stack.js').then(m => new m.StackCommands(this.aws, this.config));
      const outputs = await stackCommands.outputs();
      
      // Try both prefixed and non-prefixed output keys
      const prefixedKey = `${env.stackName}-${outputKey}`;
      return outputs[prefixedKey] || outputs[outputKey] || `${env.stackName}-patient-data`;
    } catch (error) {
      // Fallback to constructed table name
      return `${env.stackName}-patient-data`;
    }
  }

  _displayItems(items) {
    if (items.length === 0) return;

    // Get all unique keys across all items
    const allKeys = new Set();
    items.forEach(item => {
      Object.keys(item).forEach(key => allKeys.add(key));
    });

    // Convert to array and sort, with PK and SK first
    const orderedKeys = Array.from(allKeys).sort((a, b) => {
      if (a === 'PK') return -1;
      if (b === 'PK') return 1;
      if (a === 'SK') return -1;
      if (b === 'SK') return 1;
      return a.localeCompare(b);
    });

    // Create table data
    const tableData = [
      orderedKeys, // Header row
      ...items.map(item => 
        orderedKeys.map(key => {
          const value = item[key];
          if (value === undefined || value === null) return '';
          if (typeof value === 'object') return JSON.stringify(value);
          return String(value);
        })
      )
    ];

    // Configure table display
    const config = {
      header: {
        alignment: 'center',
        content: chalk.cyan('Items')
      },
      columnDefault: {
        width: 20,
        truncate: 100
      },
      columns: orderedKeys.reduce((acc, key, index) => {
        acc[index] = {
          alignment: key === 'PK' || key === 'SK' ? 'left' : 'center',
          width: key === 'PK' || key === 'SK' ? 30 : 20
        };
        return acc;
      }, {})
    };

    console.log(table(tableData, config));
  }

  _formatTableStatus(status) {
    const statusColors = {
      ACTIVE: chalk.green,
      CREATING: chalk.yellow,
      UPDATING: chalk.yellow,
      DELETING: chalk.red,
      ARCHIVED: chalk.gray
    };

    const colorFn = statusColors[status] || chalk.gray;
    return colorFn(status);
  }

  _formatBytes(bytes) {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  }
}

export default DataCommands;