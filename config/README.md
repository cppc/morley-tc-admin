# Environment-Specific Configuration System

The TC CDK stack now supports environment-specific configuration through a centralized configuration management system. This allows you to customize deployment parameters, authentication settings, polling configurations, and resource settings on a per-environment basis.

## Directory Structure

```
config/
├── README.md              # This documentation
├── common.json            # Base configuration shared across all environments
└── environments/          # Environment-specific configuration overrides
    ├── dev.json          # Development environment settings
    ├── test.json         # Test environment settings  
    ├── temp.json         # Temporary environment settings
    └── prod.json         # Production environment settings
```

## Configuration Files

### `common.json`
Contains the base configuration that applies to all environments. Environment-specific files override these values.

### Environment Files
Each environment file (`dev.json`, `prod.json`, etc.) contains only the settings that differ from the base configuration. The system performs a deep merge of the common configuration with the environment-specific overrides.

## Key Configuration Sections

### Authentication (`auth`)
- **passwordPolicy**: Password complexity requirements
- **tokenValidity**: JWT token lifetimes
- **mfa**: Multi-factor authentication setting (OFF, OPTIONAL, REQUIRED)
- **accountRecovery**: Account recovery method
- **selfSignUpEnabled**: Whether users can self-register

### Polling (`polling`)
- **defaultFrequency**: How often to poll for data (e.g., "1h", "30m")
- **defaultEnabled**: Whether polling is enabled by default
- **batchSizes**: SQS batch processing sizes for different queues
- **timeouts**: Processing timeout durations

### API (`api`)
- **enableLogging**: Whether to enable API Gateway logging
- **corsEnabled**: CORS configuration

### Step Functions (`stepFunctions`)
- **schedule**: EventBridge rule configuration
  - **rate**: How often to trigger (e.g., "5m", "1h")
  - **enabled**: Whether the schedule is active

### Lambda (`lambda`)
- **timeout**: Function timeout duration
- **memorySize**: Memory allocation in MB

### Resources (`resources`)
- **removalPolicy**: What happens to resources when stack is deleted (DESTROY, RETAIN)

### Admin (`admin`)
- **email**: Default admin user email address

### Report Generator (`reportGenerator`)
- **pdfOutputMode**: PDF output format ("BASE64", "S3", "DUAL")
- **alwaysStoreS3**: Always store PDFs in S3 regardless of output mode
- **maxBase64Size**: Maximum size for base64 encoded PDFs (bytes)
- **enableFhirIntegration**: Enable integration with ThoroughCare FHIR API

## Configuration Management Tools

### List Available Environments
```bash
node scripts/config-tools.js list
```

### Validate Configuration
```bash
node scripts/config-tools.js validate dev
node scripts/config-tools.js validate prod
```

### Show Merged Configuration
```bash
node scripts/config-tools.js show dev
```

### Compare Environments
```bash
node scripts/config-tools.js diff dev prod
```

### Help
```bash
node scripts/config-tools.js help
```

## Duration Formats

Duration strings use the format: `{number}{unit}`

- `s` = seconds (e.g., "30s")
- `m` = minutes (e.g., "15m")
- `h` = hours (e.g., "2h")
- `d` = days (e.g., "7d")

Examples: `"5m"`, `"1h"`, `"30d"`

## PDF Output Modes

The report generator supports different PDF output formats:

- **BASE64**: Generates PDF as base64 string for inline storage in DocumentReference
- **S3**: Uploads PDF to S3 and stores download URL in DocumentReference  
- **DUAL**: Generates both base64 content and S3 upload for maximum flexibility

The `alwaysStoreS3` setting can force S3 storage even when using BASE64 mode, providing a backup copy in S3 while maintaining inline content for API compatibility.

## Environment Examples

### Development Environment (`dev.json`)
- Relaxed security settings
- Frequent polling for testing
- Detailed logging enabled
- Resources destroyed on stack deletion

### Production Environment (`prod.json`)
- Strict security requirements
- Conservative polling frequency
- Logging disabled for performance
- Resources retained on stack deletion
- Shorter token validity periods

## Deployment Usage

The configuration system is automatically used when deploying TC stacks:

```bash
# Deploy to development with dev.json configuration
./deploytc dev

# Deploy to production with prod.json configuration
./deploytc prod

# CDK commands also work
cdk deploy -c project_name="primo-tc" -c env_name="dev"
```

## Adding New Environments

1. Create a new JSON file in `config/environments/` (e.g., `staging.json`)
2. Add only the settings that differ from `common.json`
3. Validate the configuration: `node scripts/config-tools.js validate staging`
4. Deploy: `./deploytc staging`

## Configuration Validation

The system automatically validates:
- Required fields are present
- Duration formats are correct
- Configuration files are valid JSON
- Environment-specific files exist (with graceful fallback to common.json)

## Extending Configuration

To add new configuration parameters:

1. Add the field to `common.json` with a sensible default
2. Override in environment files as needed
3. Update the CDK constructs to use the new configuration
4. Update this documentation

## Error Handling

- Missing environment files fall back to `common.json`
- Invalid JSON files cause deployment to fail early
- Invalid duration formats are caught during validation
- Missing required fields are reported with clear error messages

## Best Practices

1. **Keep common.json minimal**: Only include settings shared across ALL environments
2. **Environment-specific overrides**: Only specify values that differ from common
3. **Validate before deploying**: Always run `config-tools.js validate` before deployment
4. **Use version control**: Commit all configuration changes
5. **Document changes**: Update this README when adding new configuration options
6. **Test configurations**: Use the diff tool to understand changes between environments

## Security Considerations

- **Production secrets**: Never store actual secrets in configuration files
- **Email addresses**: Use environment-appropriate email addresses
- **Token validity**: Shorter tokens for production, longer for development
- **Removal policies**: Use RETAIN for production to prevent accidental data loss