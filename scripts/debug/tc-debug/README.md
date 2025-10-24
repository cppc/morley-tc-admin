# TC Debug Tool

A comprehensive command-line debugging and monitoring tool for the TC (Trauma Center) stack development workflow.

## Features

- **Interactive Command Loop**: REPL-style interface for iterative debugging
- **Environment Management**: Persistent configuration for multiple environments
- **Stack Operations**: Deploy, destroy, monitor CloudFormation stacks
- **Data Management**: DynamoDB operations (get, delete, create, query, scan)
- **Smart Defaults**: Remembers frequently used values (patient IDs, queues)
- **Workflow Automation**: Predefined debugging sequences
- **Real-time Monitoring**: CloudWatch logs and SQS queue monitoring

## Installation

### Local Installation
```bash
cd scripts/tc-debug
npm install
```

### Global Installation
```bash
cd scripts/tc-debug
npm run install-global
```

## Quick Start

1. **Configure your environment**:
   ```bash
   tc-debug config show
   tc-debug config set default.env dev
   ```

2. **Check stack status**:
   ```bash
   tc-debug stack status
   ```

3. **Deploy the stack**:
   ```bash
   tc-debug stack deploy --no-approval
   ```

4. **Get a patient record**:
   ```bash
   tc-debug data get PATIENT123
   ```

5. **Start interactive shell**:
   ```bash
   tc-debug shell
   ```

## Command Reference

### Configuration Commands

```bash
tc-debug config show                    # Show current configuration
tc-debug config set <key> <value>      # Set configuration value
tc-debug config reset                   # Reset to defaults
```

### Stack Operations

```bash
tc-debug stack deploy [--no-approval]  # Deploy the TC stack
tc-debug stack destroy [--force]       # Destroy the TC stack
tc-debug stack status                   # Show stack status
tc-debug stack outputs                 # Show stack outputs
tc-debug stack events [--limit N]      # Show recent stack events
tc-debug stack resources               # List stack resources
tc-debug stack list                     # List all stacks
```

### Data Operations

```bash
tc-debug data get <PK> [SK]            # Get item from DynamoDB
tc-debug data delete <PK> [SK] [--force] # Delete item
tc-debug data create <JSON> [--file]    # Create item
tc-debug data query <expression>        # Query items
tc-debug data scan [--filter <expr>]   # Scan table
tc-debug data describe                  # Describe table
```

### Workflow Commands

```bash
tc-debug workflow debug-patient [ID]   # Debug specific patient
tc-debug workflow full-cycle           # Run complete debugging cycle
```

### Interactive Shell

```bash
tc-debug shell                         # Start interactive mode
```

In the interactive shell, you can run any command without the `tc-debug` prefix:
```
tc-debug> config show
tc-debug> data get PATIENT123
tc-debug> workflow debug-patient
```

## Configuration

The tool stores configuration in `~/.tc-debug/config.json`:

```json
{
  "default": {
    "project": "primo-tc",
    "env": "dev",
    "region": "us-east-1",
    "profile": "default"
  },
  "environments": {
    "dev": {
      "stackName": "morley-tc-dev",
      "region": "us-east-1"
    },
    "test": {
      "stackName": "morley-tc-test",
      "region": "us-east-1"
    }
  }
}
```

## Global Options

All commands support these global options:

- `--project <name>` - Override project name
- `--env <environment>` - Override environment (dev/test/prod)
- `--region <region>` - Override AWS region
- `--profile <profile>` - Override AWS profile
- `--verbose` - Show detailed output
- `--dry-run` - Show what would be executed (where applicable)

## Workflow Examples

### Typical Development Debugging Workflow

```bash
# 1. Deploy the TC stack
tc-debug stack deploy --no-approval

# 2. Delete an existing patient record
tc-debug data delete PATIENT123 --force

# 3. Start state machine (coming soon)
tc-debug sm start

# 4. Monitor logs (coming soon)
tc-debug logs follow assessment-handler

# 5. Check queues (coming soon)
tc-debug queue status
```

### Using the Automated Workflow

```bash
# Run the complete patient debugging workflow
tc-debug workflow debug-patient PATIENT123

# Or let it prompt for patient ID
tc-debug workflow debug-patient
```

### Interactive Development

```bash
# Start interactive shell
tc-debug shell

# In the shell:
tc-debug> config set default.env test
tc-debug> stack status
tc-debug> data get PATIENT123
tc-debug> workflow debug-patient
tc-debug> exit
```

## Smart Features

### Command History
The tool remembers:
- Last patient ID used
- Recent commands executed
- Common parameter values

### Auto-completion
- Tab completion for commands (when using interactive shell)
- Smart defaults based on history
- Context-aware suggestions

### Error Recovery
- Detailed error messages with suggested solutions
- Automatic retry logic for transient failures
- Resource cleanup on failures

## Development

### Adding New Commands

1. Create a new command file in `lib/commands/`
2. Import and register it in `lib/index.js`
3. Add tests in `test/`

### Project Structure

```
scripts/tc-debug/
├── bin/tc-debug              # Main executable
├── lib/
│   ├── index.js             # Main TcDebugger class
│   ├── commands/            # Command implementations
│   │   ├── stack.js
│   │   ├── data.js
│   │   └── ...
│   ├── services/            # AWS service wrappers
│   │   └── aws.js
│   └── utils/               # Utilities
│       └── config.js
├── package.json
└── README.md
```

## Troubleshooting

### Common Issues

1. **AWS Credentials**: Ensure your AWS profile is configured
   ```bash
   aws configure list
   ```

2. **CDK Not Found**: Ensure CDK is installed globally
   ```bash
   npm install -g aws-cdk
   ```

3. **Permission Denied**: Make sure the executable is properly installed
   ```bash
   chmod +x bin/tc-debug
   ```

### Debug Mode

Enable verbose logging:
```bash
tc-debug --verbose stack status
# or
export DEBUG=1
tc-debug stack status
```

## Extending the Tool

The tool is designed to be extensible. Future enhancements planned:

- [ ] SQS Queue monitoring and management
- [ ] Step Functions state machine controls
- [ ] CloudWatch logs streaming
- [ ] S3 report bucket inspection
- [ ] Lambda function invocation
- [ ] Real-time monitoring dashboard
- [ ] Report generation testing
- [ ] Batch operations
- [ ] Configuration profiles

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Add tests
5. Submit a pull request

## License

MIT License - see LICENSE file for details.