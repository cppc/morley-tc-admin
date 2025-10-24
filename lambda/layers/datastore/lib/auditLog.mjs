import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  PutCommand
} from '@aws-sdk/lib-dynamodb'

const client = new DynamoDBClient({});
const dynamo = DynamoDBDocumentClient.from(client);
const tableName = process.env.AUDIT_TABLE_NAME;

// TODO Integrate into new audit log API

export const auditLog = async (record) => {
  console.debug(record);
  const { id, clientId, assessment, values, result, requestId } = record;
  await dynamo.send(
    new PutCommand({
      TableName: tableName,
      Item: {
        id,
        clientId,
        requestId,
        assessment,
        values,
        result
      }
    })
  )
}
