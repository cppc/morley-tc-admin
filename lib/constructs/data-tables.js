import {Construct} from "constructs";
import {ApiTable} from "../patterns/resources.js";
import {ProjectionType, TableEncryption, TableV2} from "aws-cdk-lib/aws-dynamodb";
import {Effect, PolicyStatement} from "aws-cdk-lib/aws-iam";

export class PatientDataTables extends Construct {

  tables = {};

  addTable = (id, t) => this.tables[id] = t;

  createTable = (id, name, options = {}) => {
    // Add encryption configuration if enabled
    if (this.encryptionEnabled && !options.encryption) {
      options.encryption = TableEncryption.AWS_MANAGED;
    }
    this.addTable(id, new ApiTable(this, id, {name, prefix: this.prefix}, options));
  }

  createTableNamed = (id, name, options = {}) => {
    // Add encryption configuration if enabled
    if (this.encryptionEnabled && !options.encryption) {
      options.encryption = TableEncryption.AWS_MANAGED;
    }
    this.addTable(id, new ApiTable(this, id, {tableName: name}, options));
  }

  getTables() {
    return Object.values(this.tables);
  }

  getTable = id => this.tables[id];

  accessPolicy() {
    return new PolicyStatement({
      effect: Effect.ALLOW,
      actions: [
        "dynamodb:DeleteItem",
        "dynamodb:GetItem",
        "dynamodb:PutItem",
        "dynamodb:Scan",
        "dynamodb:Query",
        "dynamodb:UpdateItem",
        "dynamodb:ListTables",
        "dynamodb:BatchGetItem",
        "dynamodb:DescribeTable",
        "dynamodb:BatchWriteItem",
      ],
      resources: [
        ...this.getTables().map(t => t.table.tableArn),
        ...this.getTables()
          // .filter(t => t.hasIndex)
          .map(t => t.table.tableArn + "/index/*")
      ],
    });
  }

  grantFullAccessTo(t, p) {
    t.table.grantFullAccess(p);
  }

  grantFullAccess(id, p) {
    this.grantFullAccessTo(this.getTable(id), p);
  }

  grantAccess = prin => Object.values(this.tables).forEach((t) => this.grantFullAccessTo(t, prin));

  constructor(scope, id, prefix, encryptionEnabled = false) {
    super(scope, id);
    this.prefix = prefix;
    this.encryptionEnabled = encryptionEnabled;

    // Integration management tables
    this.createTable("resources", "Resource", {
      primaryKey: "PK",
      sortKey: "SK",
      globalIndices: [
        {
          name: "GSI1",
          partitionKey: "GSI1PK",
          sortKey: "GSI1SK",
          options: {
            projectionType: ProjectionType.KEYS_ONLY,
          }
        }
      ]
    });
    // this.addTable("jobs", "Job", {
    //   primaryKey: "PK",
    //   sortKey: "SK",
    // });
    this.createTable("patient-data", "PatientRecord", {
      primaryKey: "PK",
      sortKey: "SK",
    });
    this.createTableNamed("health-codes", "healthcare-codes");

    // Audit log table for TC admin operations and polling events
    this.createTable("audit-log", "AuditLog", {
      primaryKey: "PK",
      sortKey: "SK",
      globalIndices: [
        {
          name: "GSI1",
          partitionKey: "eventType",
          sortKey: "timestamp",
          options: {
            projectionType: ProjectionType.ALL,
          }
        }
      ]
    });

    // DocumentReference table for managing PDF report references with auto-incrementing IDs
    this.createTable("document-references", "DocumentReference", {
      primaryKey: "PK", // Format: "DOC#{id}"
      sortKey: "SK",    // Format: "ORG#{organizationId}#PAT#{patientId}"
      globalIndices: [
        {
          name: "GSI1",
          partitionKey: "organizationId",
          sortKey: "patientId",
          options: {
            projectionType: ProjectionType.ALL,
          }
        },
        {
          name: "GSI2",
          partitionKey: "patientId",
          sortKey: "createdAt",
          options: {
            projectionType: ProjectionType.ALL,
          }
        }
      ]
    });
    
    // Execution log table for tracking state machine executions
    this.createTable("execution-log", "ExecutionLog", {
      primaryKey: "executionId",
      sortKey: "timestamp",
      globalIndices: [
        {
          name: "status-timestamp-index",
          partitionKey: "status",
          sortKey: "timestamp",
          options: {
            projectionType: ProjectionType.ALL,
          }
        },
        {
          name: "startTime-index",
          partitionKey: "datePartition",  // Format: "YYYY-MM-DD"
          sortKey: "startTime",
          options: {
            projectionType: ProjectionType.ALL,
          }
        }
      ]
    });
  }

  outputs() {
    return [
      ['PatientRecordTable', this.getTable('patient-data').table.tableName],
      ['HealthcareCodesTable', this.getTable('health-codes').table.tableName],
      ['AuditLogTable', this.getTable('audit-log').table.tableName],
      ['DocumentReferenceTable', this.getTable('document-references').table.tableName],
      ['ExecutionLogTable', this.getTable('execution-log').table.tableName],
    ]
  }
}
