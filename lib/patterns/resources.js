import {Construct} from "constructs";
import {
  AuroraMysqlEngineVersion,
  ClusterInstance,
  DatabaseCluster,
  DatabaseClusterEngine,
  SubnetGroup
} from "aws-cdk-lib/aws-rds";

import {SecurityGroup} from "aws-cdk-lib/aws-ec2";
import {AttributeType, TableEncryption, TableV2} from "aws-cdk-lib/aws-dynamodb";
import {RemovalPolicy, Stack} from "aws-cdk-lib";

export class ApiTable extends Construct {
  tableIdentifier = (name) => name ?? "";

  makeTable(options = {}) {
    const {primaryKey = 'id', sortKey, indices, globalIndices, encryption} = options;
    let tableOptions = {
      partitionKey: {
        name: primaryKey,
        type: AttributeType.STRING,
      },
      removalPolicy: RemovalPolicy.DESTROY,
    };
    // Add encryption if specified
    if (encryption !== undefined) {
      tableOptions.encryption = encryption;
    }
    if (sortKey) {
      tableOptions.sortKey = {
        name: sortKey,
        type: AttributeType.STRING,
      }
    }
    if (indices) {
      tableOptions.localSecondaryIndexes = indices.reduce((lsi, idx) => {
        const {name, sortKey} = idx;
        lsi.push({
          indexName: name,
          ...(sortKey ? {
            name: sortKey,
            type: AttributeType.STRING,
          } : {}),
        });
        return lsi;
      }, [])
    }
    if (globalIndices) {
      tableOptions.globalSecondaryIndexes = globalIndices.reduce((lsi, idx) => {
        const {name, sortKey, partitionKey, options = {}} = idx;
        lsi.push({
          indexName: name,
          partitionKey: {
            name: partitionKey,
            type: AttributeType.STRING,
          },
          ...(sortKey ? {
            name: sortKey,
            type: AttributeType.STRING,
          } : {}),
          ...options,
        });
        return lsi;
      }, [])
    }
    return new TableV2(this, this.tableName, {
      tableName: this.tableIdentifier(this.tableName),
      ...tableOptions,
    })
  }

  constructor(scope, id, props = {}, tableProps = {}) {
    super(scope, id);
    if (props.tableName) {
      this.tableName = props.tableName;
      this.table = TableV2.fromTableName(this, this.tableName, this.tableName);
    } else {
      this.tableName = (props.prefix || Stack.of(scope).stackName) + "-" + (props.name || `${id}-Table`)
      this.table = this.makeTable(tableProps);
    }
  }
}

export class MorleyPatientDatabase extends Construct {

  constructor(scope, id, props) {
    super(scope, id);
    const {databaseName, securityGroupId, subnetGroupName} = props;

    const dbCluster = this.makePatientDataCluster(
      databaseName,
      this.makeSecurityGroup(securityGroupId),
      this.makeSubnetGroup(subnetGroupName)
    )
  }

  makePatientDataCluster(databaseName, securityGroup, subnetGroup) {
    return new DatabaseCluster(this, 'PatientDataCluster', {
      engine: DatabaseClusterEngine.auroraMysql({
        version: AuroraMysqlEngineVersion.VER_2_12_2
      }),
      credentials: {
        username: 'admin',
        password: 'Ch4ng3me!'
      },
      writer: ClusterInstance.provisioned('writer', {
        publiclyAccessible: false,
      }),
      readers: [
        ClusterInstance.provisioned('reader1', {promotionTier: 1}),
        ClusterInstance.serverlessV2('reader2'),
      ],
      storageEncrypted: true,
      defaultDatabaseName: databaseName,
      securityGroups: [
        securityGroup
      ],
      subnetGroup
    });
  }

  makeSecurityGroup(securityGroupId) {
    if (securityGroupId) {
      return SecurityGroup.fromSecurityGroupId(this, "db-security-group", securityGroupId);
    }
  }

  makeSubnetGroup(subnetGroupName) {
    if (subnetGroupName) {
      return SubnetGroup.fromSubnetGroupName(this, "db-subnet-group", subnetGroupName)
    }
  }
}
