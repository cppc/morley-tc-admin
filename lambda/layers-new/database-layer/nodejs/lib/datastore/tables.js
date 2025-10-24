import {
  ListTablesCommand, CreateTableCommand,
  DeleteTableCommand, DescribeTableCommand,
  ResourceNotFoundException
} from '@aws-sdk/client-dynamodb';
import {DatastoreException} from "./dbexception.js";

export async function listTables(client) {
  let result = await client.send(new ListTablesCommand({}));
  if (result) {
    result = result["TableNames"]
  } else {
    result = []
  }
  return result;
}

export async function getTable(client, name) {
  try {
    const tableResponse = await client.send(new DescribeTableCommand({
      TableName: name
    }));
    // console.debug(`Table ${name}`, tableResponse);
    return tableResponse.Table;
  } catch (e) {
    if (e instanceof ResourceNotFoundException) {
      return null;
    } else {
      console.error("Invalid table get:", e);
      throw new DatastoreException("Invalid get")
    }
  }
}

export async function deleteTable(client, name) {
  try {
    const tableResponse = await client.send(new DeleteTableCommand({
      TableName: name
    }));
    console.debug(`Delete table ${name}`, tableResponse);
  } catch (e) {
    console.error("Invalid table delete:", e);
    throw new DatastoreException("Invalid table delete")
  }
}

export async function createTable(client, name, primaryKey, sortKey, indices) {
  let input = {
    TableName: name,
    "ProvisionedThroughput": {
      "ReadCapacityUnits": 5,
      "WriteCapacityUnits": 5
    },
    AttributeDefinitions: [
      {AttributeName: primaryKey, AttributeType: 'S'}
    ],
    KeySchema: [
      {
        AttributeName: primaryKey,
        KeyType: "HASH"
      }
    ]
  };
  if (sortKey) {
    input.AttributeDefinitions.push({
      AttributeName: sortKey,
      AttributeType: 'S'
    });
    input.KeySchema.push({
      AttributeName: sortKey,
      KeyType: "RANGE"
    })
  }
  if (indices) {
    input = indices.reduce((inp, idx) => {
      if (!inp.LocalSecondaryIndexes) {
        inp.LocalSecondaryIndexes = [];
      }
      inp.LocalSecondaryIndexes.push({
        IndexName: idx.name,
        KeySchema: [
          {
            AttributeName: primaryKey,
            KeyType: "HASH"
          },
          {
            AttributeName: idx.sortKey,
            KeyType: "RANGE"
          }
        ],
        Projection: {
          ProjectionType: "ALL"
        }
      });
      if (!inp.AttributeDefinitions.find(ad => ad.AttributeName === idx.sortKey)) {
        inp.AttributeDefinitions.push({
          AttributeName: idx.sortKey,
          AttributeType: 'S'
        })
      }
      return inp;
    }, input)
  }

  // console.debug("Creating table:", name, input);
  let result = null;
  try {
    result = await client.send(new CreateTableCommand(input));
    // console.debug("Result:", result);
  } catch (err) {
    console.error(err);
  }
  return result;
}

export function tableName(name) {
  console.debug("Generate table name:", name, process.env.DYNAMO_TABLE_PREFIX);
  const prefix = process.env.DYNAMO_TABLE_PREFIX ?? `${process.env.AWS_LAMBDA_FUNCTION_NAME}-${process.env.AWS_REGION}`
  console.debug("Prefix:", prefix);
  return `${prefix}-${name}`
}
