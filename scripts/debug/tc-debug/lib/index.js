import { Command } from 'commander';
import chalk from 'chalk';
import inquirer from 'inquirer';

import { ConfigManager } from './utils/config.js';
import { AwsServices } from './services/aws.js';
import { StackCommands } from './commands/stack.js';
import { DataCommands } from './commands/data.js';

export class TcDebugger {
  constructor() {
    this.config = new ConfigManager();
    this.aws = null;
    this.commands = {};
    
    // Initialize the CLI
    this.program = new Command();
    this.setupCommands();
  }

  async init() {
    await this.config.init();
    
    // Initialize AWS services with current config
    const env = this.config.getCurrentEnvironment();
    this.aws = new AwsServices(env);
    
    // Initialize command handlers
    this.commands.stack = new StackCommands(this.aws, this.config);
    this.commands.data = new DataCommands(this.aws, this.config);
  }

  setupCommands() {
    this.program
      .name('tc-debug')
      .description('TC Stack Development Debugging and Monitoring Tool')
      .version('1.0.0')
      .option('--project <name>', 'Project name')
      .option('--env <environment>', 'Environment (dev/test/prod)')
      .option('--region <region>', 'AWS region')
      .option('--profile <profile>', 'AWS profile')
      .option('--verbose', 'Verbose output')
      .option('--dry-run', 'Show what would be executed')
      .hook('preAction', (thisCommand, actionCommand) => {
        // Update config with command line options
        const options = thisCommand.opts();
        if (options.project) this.config.setProject(options.project);
        if (options.env) this.config.setEnvironment(options.env);
        if (options.region) this.config.set('default.region', options.region);
        if (options.profile) this.config.set('default.profile', options.profile);
        
        // Reinitialize AWS services if config changed
        if (options.env || options.region || options.profile) {
          const env = this.config.getCurrentEnvironment();
          this.aws.updateConfig(env);
        }
      });

    // Configuration commands
    const configCmd = this.program
      .command('config')
      .description('Manage configuration');
    
    configCmd
      .command('show')
      .description('Show current configuration')
      .action(() => this.config.show());
    
    configCmd
      .command('set')
      .description('Set configuration value')
      .argument('<key>', 'Configuration key')
      .argument('<value>', 'Configuration value')
      .action((key, value) => {
        this.config.set(key, value);
        console.log(chalk.green(`✅ Set ${key} = ${value}`));
      });
    
    configCmd
      .command('reset')
      .description('Reset configuration to defaults')
      .action(() => this.config.reset());

    // Stack commands
    const stackCmd = this.program
      .command('stack')
      .description('CloudFormation stack operations');
    
    stackCmd
      .command('deploy')
      .description('Deploy the TC stack')
      .option('-y, --no-approval', 'Skip approval prompts')
      .option('-c, --context <key=value>', 'Additional CDK context', this.parseContext, {})
      .action(async (options) => {
        await this.executeCommand('stack', 'deploy', [options]);
      });
    
    stackCmd
      .command('destroy')
      .description('Destroy the TC stack')
      .option('--force', 'Force destruction without confirmation')
      .action(async (options) => {
        await this.executeCommand('stack', 'destroy', [options]);
      });
    
    stackCmd
      .command('status')
      .description('Show stack status')
      .action(async () => {
        await this.executeCommand('stack', 'status', []);
      });
    
    stackCmd
      .command('outputs')
      .description('Show stack outputs')
      .action(async () => {
        const result = await this.commands.stack.outputs();
        if (Object.keys(result).length > 0) {
          console.log(chalk.blue('📋 Stack Outputs:'));
          Object.entries(result).forEach(([key, value]) => {
            console.log(`   ${key}: ${value}`);
          });
        } else {
          console.log(chalk.yellow('⚠️  No outputs found or stack doesn\'t exist'));
        }
      });

    stackCmd
      .command('events')
      .description('Show recent stack events')
      .option('-l, --limit <number>', 'Number of events to show', '20')
      .action(async (options) => {
        await this.executeCommand('stack', 'events', [{ limit: parseInt(options.limit) }]);
      });

    stackCmd
      .command('resources')
      .description('List stack resources')
      .action(async () => {
        await this.executeCommand('stack', 'resources', []);
      });

    stackCmd
      .command('list')
      .description('List all stacks')
      .action(async () => {
        await this.executeCommand('stack', 'list', []);
      });

    // Data commands
    const dataCmd = this.program
      .command('data')
      .description('DynamoDB data operations');
    
    dataCmd
      .command('get')
      .description('Get an item from DynamoDB')
      .argument('<pk>', 'Partition key')
      .argument('[sk]', 'Sort key (optional)')
      .option('--table <name>', 'Table name override')
      .action(async (pk, sk, options) => {
        await this.executeCommand('data', 'get', [pk, sk, options]);
      });
    
    dataCmd
      .command('delete')
      .description('Delete an item from DynamoDB')
      .argument('<pk>', 'Partition key')
      .argument('[sk]', 'Sort key (optional)')
      .option('--table <name>', 'Table name override')
      .option('--force', 'Force deletion without confirmation')
      .action(async (pk, sk, options) => {
        await this.executeCommand('data', 'delete', [pk, sk, options]);
      });
    
    dataCmd
      .command('create')
      .description('Create an item in DynamoDB')
      .argument('[data]', 'JSON data or use --file')
      .option('--file <path>', 'Read data from JSON file')
      .option('--table <name>', 'Table name override')
      .action(async (data, options) => {
        if (!data && !options.file) {
          console.error(chalk.red('❌ Either provide JSON data or use --file option'));
          return;
        }
        await this.executeCommand('data', 'create', [data, options]);
      });
    
    dataCmd
      .command('query')
      .description('Query items from DynamoDB')
      .argument('<expression>', 'Key condition expression')
      .option('--table <name>', 'Table name override')
      .option('--index <name>', 'Index name')
      .option('--limit <number>', 'Maximum number of items', '20')
      .action(async (expression, options) => {
        options.limit = parseInt(options.limit);
        await this.executeCommand('data', 'query', [expression, options]);
      });
    
    dataCmd
      .command('scan')
      .description('Scan items from DynamoDB')
      .option('--table <name>', 'Table name override')
      .option('--filter <expression>', 'Filter expression')
      .option('--limit <number>', 'Maximum number of items', '20')
      .action(async (options) => {
        options.limit = parseInt(options.limit);
        await this.executeCommand('data', 'scan', [options]);
      });
    
    dataCmd
      .command('describe')
      .description('Describe DynamoDB table')
      .option('--table <name>', 'Table name override')
      .action(async (options) => {
        await this.executeCommand('data', 'describe', [options]);
      });

    // Interactive shell command
    this.program
      .command('shell')
      .description('Start interactive shell')
      .action(async () => {
        await this.startInteractiveShell();
      });

    // Quick workflow commands
    const workflowCmd = this.program
      .command('workflow')
      .description('Predefined workflows');
    
    workflowCmd
      .command('debug-patient')
      .description('Debug a specific patient record')
      .argument('[patientId]', 'Patient ID (will prompt if not provided)')
      .action(async (patientId) => {
        await this.debugPatientWorkflow(patientId);
      });
    
    workflowCmd
      .command('full-cycle')
      .description('Run a full debugging cycle')
      .action(async () => {
        await this.fullCycleWorkflow();
      });
  }

  parseContext(value, previous) {
    const [key, val] = value.split('=');
    return { ...previous, [key]: val };
  }

  async executeCommand(commandType, method, args) {
    try {
      if (!this.commands[commandType]) {
        console.error(chalk.red(`❌ Unknown command type: ${commandType}`));
        return;
      }

      if (!this.commands[commandType][method]) {
        console.error(chalk.red(`❌ Unknown method: ${method} for ${commandType}`));
        return;
      }

      const result = await this.commands[commandType][method](...args);
      
      // Add to history
      this.config.addToHistory(commandType, args, result);
      
      return result;
    } catch (error) {
      console.error(chalk.red(`❌ Error executing ${commandType} ${method}:`), error.message);
      if (this.program.opts().verbose) {
        console.error(error.stack);
      }
      return { success: false, error: error.message };
    }
  }

  async debugPatientWorkflow(patientId) {
    console.log(chalk.blue('🔬 Starting Patient Debug Workflow'));
    
    // Use provided ID or get from history or prompt
    if (!patientId) {
      const lastPatientId = this.config.getLastPatientId();
      if (lastPatientId) {
        const { useLastId } = await inquirer.prompt([
          {
            type: 'confirm',
            name: 'useLastId',
            message: `Use last patient ID: ${lastPatientId}?`,
            default: true
          }
        ]);
        
        if (useLastId) {
          patientId = lastPatientId;
        }
      }
      
      if (!patientId) {
        const { inputPatientId } = await inquirer.prompt([
          {
            type: 'input',
            name: 'inputPatientId',
            message: 'Enter patient ID:',
            validate: (input) => input.trim().length > 0 || 'Patient ID is required'
          }
        ]);
        patientId = inputPatientId;
      }
    }

    console.log(chalk.yellow(`🔍 Debugging patient: ${patientId}`));
    
    // Step 1: Check if patient record exists
    console.log(chalk.blue('1️⃣  Checking patient record...'));
    const patientResult = await this.commands.data.get(patientId);
    
    if (!patientResult.success) {
      console.log(chalk.red('❌ Patient record not found'));
      
      const { createSample } = await inquirer.prompt([
        {
          type: 'confirm',
          name: 'createSample',
          message: 'Would you like to create a sample patient record?',
          default: false
        }
      ]);
      
      if (createSample) {
        const sampleData = {
          PK: patientId,
          SK: 'PATIENT',
          patientId: patientId,
          name: 'Test Patient',
          status: 'active',
          createdAt: new Date().toISOString()
        };
        
        await this.commands.data.create(sampleData);
      }
      return;
    }
    
    // Step 2: Show current status
    console.log(chalk.green('✅ Patient record found'));
    
    // Step 3: Check stack status
    console.log(chalk.blue('2️⃣  Checking stack status...'));
    const stackResult = await this.commands.stack.status();
    
    if (!stackResult.success) {
      console.log(chalk.red('❌ Stack not available - consider deploying first'));
      return;
    }
    
    console.log(chalk.green('✅ Stack is active'));
    
    // Step 4: Provide next steps
    console.log(chalk.blue('3️⃣  Next steps:'));
    console.log('   • Run assessment test: tc-debug queue send assessment-request test-data.json');
    console.log('   • Monitor logs: tc-debug logs follow assessment-handler');
    console.log('   • Check queue status: tc-debug queue status');
    console.log('   • Start state machine: tc-debug sm start');
  }

  async fullCycleWorkflow() {
    console.log(chalk.blue('🔄 Starting Full Cycle Workflow'));
    
    const steps = [
      { name: 'Deploy Stack', action: () => this.commands.stack.deploy({ noApproval: true }) },
      { name: 'Check Stack Status', action: () => this.commands.stack.status() },
      { name: 'Create Test Patient', action: () => this.createTestPatient() },
      { name: 'Start State Machine', action: () => this.startStateMachine() }
    ];
    
    for (const [index, step] of steps.entries()) {
      console.log(chalk.blue(`${index + 1}️⃣  ${step.name}...`));
      
      const result = await step.action();
      
      if (!result.success) {
        console.log(chalk.red(`❌ Failed at step: ${step.name}`));
        console.log(`   Error: ${result.error}`);
        return;
      }
      
      console.log(chalk.green(`✅ ${step.name} completed`));
    }
    
    console.log(chalk.green('🎉 Full cycle workflow completed successfully!'));
  }

  async createTestPatient() {
    const testPatientData = {
      PK: `TEST-${Date.now()}`,
      SK: 'PATIENT',
      patientId: `TEST-${Date.now()}`,
      name: 'Test Patient',
      age: 45,
      status: 'active',
      createdAt: new Date().toISOString()
    };
    
    return await this.commands.data.create(testPatientData);
  }

  async startStateMachine() {
    // This would require implementing the state machine commands
    // For now, return a placeholder success
    console.log('   State machine functionality coming soon...');
    return { success: true };
  }

  async startInteractiveShell() {
    console.log(chalk.green('🚀 TC Debug Interactive Shell'));
    console.log('Type "help" for available commands or "exit" to quit');
    
    const env = this.config.getCurrentEnvironment();
    console.log(chalk.blue(`Current environment: ${env.project}-${env.env} (${env.region})`));
    console.log('');

    while (true) {
      try {
        const { command } = await inquirer.prompt([
          {
            type: 'input',
            name: 'command',
            message: chalk.cyan('tc-debug>'),
            prefix: ''
          }
        ]);

        if (command.trim() === 'exit' || command.trim() === 'quit') {
          break;
        }

        if (command.trim() === 'help') {
          this.showInteractiveHelp();
          continue;
        }

        if (command.trim() === '') {
          continue;
        }

        // Parse and execute the command
        const args = command.trim().split(/\s+/);
        
        // Simulate running the command by parsing it with commander
        try {
          await this.program.parseAsync(['node', 'tc-debug', ...args]);
        } catch (error) {
          if (error.code !== 'commander.help' && error.code !== 'commander.version') {
            console.error(chalk.red(`❌ ${error.message}`));
          }
        }

      } catch (error) {
        if (error.isTtyError) {
          // Prompt couldn't be rendered in the current environment
          break;
        } else {
          console.error(chalk.red(`❌ Error: ${error.message}`));
        }
      }
    }

    console.log(chalk.blue('👋 Goodbye!'));
  }

  showInteractiveHelp() {
    console.log(chalk.yellow('Available commands:'));
    console.log('  config show           - Show current configuration');
    console.log('  stack status          - Check stack status');
    console.log('  stack deploy          - Deploy the stack');
    console.log('  data get <pk> [sk]    - Get a DynamoDB item');
    console.log('  data delete <pk> [sk] - Delete a DynamoDB item');
    console.log('  workflow debug-patient - Debug patient workflow');
    console.log('  help                  - Show this help');
    console.log('  exit                  - Exit interactive shell');
  }

  async run(argv) {
    await this.init();
    
    // If no arguments provided, show help
    if (argv.length <= 2) {
      this.program.help();
      return;
    }

    try {
      await this.program.parseAsync(argv);
    } catch (error) {
      if (error.code !== 'commander.help' && error.code !== 'commander.version') {
        console.error(chalk.red(`❌ ${error.message}`));
        process.exit(1);
      }
    }
  }
}

export default TcDebugger;