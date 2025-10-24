import {
  badRequest,
  notFound,
  OperationOutcomeError,
  matchesSearchRequest,
  Operator,
} from '@medplum/core';
import {applyPatch} from "rfc6902";
import {DynamoDBClient} from '@aws-sdk/client-dynamodb';
import {DynamoDBDocumentClient, PutCommand, QueryCommand, BatchWriteCommand} from '@aws-sdk/lib-dynamodb';
import {FhirRepository, sortComparator} from './repo.js';
import {ulid} from "ulid";

export class DynamoRepository extends FhirRepository {
  constructor(table = "ResourceTable_v1") {
    super();
    this.tableName = table;
    this.client = new DynamoDBClient({});
    this.docClient = DynamoDBDocumentClient.from(this.client);
  }

  setMode(_mode) {
    throw new Error('Method not implemented.');
  }

  async createBatch(resources) {
    // chunkArray is a local convenience function. It takes an array and returns
    // a generator function. The generator function yields every N items.
    console.debug("create batch - table:", this.tableName);
    console.debug("create batch - items:", resources);
    const resourceChunks = chunkArray(resources, 25);
    console.debug("create batch - chunks:", resourceChunks);

    let response = {};

    // For every chunk of 25 movies, make one BatchWrite request.
    const result = await Promise.all(resourceChunks.map(async chunk => {
      console.debug("create batch - chunk:", chunk);
      const putRequests = chunk.map((rsrc) => {
        const {resourceType, id} = rsrc;
        return ({
          PutRequest: {
            Item: this.createResourceItem(resourceType, rsrc, id),
          },
        });
      });

      const command = new BatchWriteCommand({
        RequestItems: {
          [this.tableName]: putRequests,
        },
      });

      response = await this.docClient.send(command);
      console.log(response);
      return response;
    }));
    console.debug("create batch - result:", result);
    return result;
  };

  async createResource(resource, options) {
    let id;
    if (options.assignedId) {
      id = resource.id
    }
    const item = this.createResourceItem(resource.resourceType, resource, id);
    const command = new PutCommand({
      TableName: this.tableName,
      Item: item,
    });

    const response = await this.docClient.send(command);
    console.log(response);
    return toResource(removeKeys(item));
  }

  async readResource(resourceType, id) {
    const command = new QueryCommand({
      TableName: this.tableName,
      KeyConditionExpression: `#pk = :resourceKey`,
      ExpressionAttributeValues: {
        ":resourceKey": `${toResourceKey(resourceType, id)}`,
      },
      ExpressionAttributeNames: {
        "#pk": "PK",
      },
      ScanIndexForward: false,
      Limit: 1,
    });
    const response = await this.docClient.send(command);
    console.log(response);
    if (response && response.Count === 1 && response.Items) {
      const resource = response.Items[0];
      console.debug(resource);
      return resource;
    } else {
      throw new OperationOutcomeError(notFound);
    }
  }

  readReference(reference) {
    const parts = reference.reference?.split('/');
    if (!parts || parts.length !== 2) {
      throw new OperationOutcomeError(badRequest('Invalid reference'));
    }
    return this.readResource(parts[0], parts[1]);
  }

  async readReferences(references) {
    return Promise.all(references.map((r) => this.readReference(r)));
  }

  makeEntry(r) {
    return {resource: toResource(removeKeys(r))};
  }

  makeBundle(resources, type = 'searchset', total) {
    return {
      resourceType: 'Bundle',
      type,
      entry: resources.map((r) => this.makeEntry(r)),
      total,
    };
  }

  async readHistory(resourceType, id) {
    const command = new QueryCommand({
      TableName: this.tableName,
      KeyConditionExpression: `#pk = :resourceKey`,
      ExpressionAttributeValues: {
        ":resourceKey": `${toResourceKey(resourceType, id)}`,
      },
      ExpressionAttributeNames: {
        "#pk": "PK",
      },
      ScanIndexForward: false,
    });
    const response = await this.docClient.send(command);
    console.log(response);
    if (response && response.Count === 1 && response.Items) {
      const resources = response.Items;
      console.debug(resources);
      return this.makeBundle(resources, 'history');
    } else {
      throw new OperationOutcomeError(notFound);
    }
  }

  async queryOne(command) {
    const response = await this.docClient.send(command);
    console.log(response);
    if (response && response.Count === 1 && response.Items) {
      const resource = response.Items[0];
      console.debug(resource);
      return toResource(resource);
    } else {
      throw new OperationOutcomeError(notFound);
    }
  }

  async readVersion(resourceType, id, versionId) {
    const command = new GetCommand({
      TableName: this.tableName,
      Key: {
        PK: toResourceKey(resourceType, id),
        SK: versionId
      },
    });
    return await this.queryOne(command);
  }

  async updateResource(resource, options) {
    if (resource.id) {
      const {resourceType, id} = resource;
      if (options.ifMatch) {
        const currentResource = await this.readResource(resourceType, id);
        console.debug(currentResource);
        if (currentResource) {
          if (options.ifMatch !== currentResource.meta.versionId) {
            console.error(`Match failed: ${options.ifMatch} -- ${currentResource.meta.versionId}`);
            return null;
          }
        }
      }
      return await this.createResource(resource, {
        assignedId: true
      })
    }
    throw new OperationOutcomeError(badRequest('Missing id'));
  }

  async deleteResource(resourceType, id) {
    const response = await this.updateResource({
      resourceType,
      id,
      versionId: newVersionId(),
      _deleted: true,
    });
    console.debug(response);
  }

  async patchResource(resourceType, id, patch) {
    if (resourceType && id && patch && patch.length > 0) {
      const currentResource = await this.readResource(resourceType, id);
      if (currentResource) {
        let patchResult;
        try {
          patchResult = applyPatch(currentResource, patch).filter(Boolean);
          if (patchResult.length > 0) {
            console.error("Error patching:", currentResource, patch, patchResult);
            return null;
          }
        } catch (error) {
          console.error("Exception applying patch:", patch, "to", currentResource, error);
          return null;
        }
        return await this.updateResource(currentResource);
      }
    }
  }

  async getResources(resourceType) {
    const command = new QueryCommand({
      TableName: this.tableName,
      KeyConditionExpression: `#pk = :resourceType`,
      IndexName: 'GSI1',
      ExpressionAttributeValues: {
        ":resourceType": toTypeKey(resourceType),
      },
      ExpressionAttributeNames: {
        "#pk": "GSI1PK",
      },
    });
    const ids = await this.docClient.send(command);
    console.log(ids);

    const batchCommand = new BatchGetCommand({
      RequestItems: {
        "ResourceTable_v1": {
          Keys: ids.Items.map(id => ({
            PK: id.PK,
            SK: id.SK,
          })),
        }
      }
    })
    const response = await this.docClient.send(batchCommand);
    // console.log(response);
    return response.Responses["ResourceTable_v1"].map(r => toResource(removeKeys(r)));
  }

  async search(searchRequest) {
    const {resourceType} = searchRequest;
    const resources = await this.getResources(resourceType);
    let entry = resources.filter(r => matchesSearchRequest(r, searchRequest)).map(resource => ({resource}));
    const total = entry.length;
    if (searchRequest.sortRules) {
      for (const sortRule of searchRequest.sortRules) {
        entry = entry.sort((a, b) => sortComparator(a.resource, b.resource, sortRule));
      }
    }
    if (searchRequest.offset !== undefined) {
      entry = entry.slice(searchRequest.offset);
    }
    if (searchRequest.count !== undefined) {
      entry = entry.slice(0, searchRequest.count);
    }
    return this.makeBundle(entry, 'searchset', total);
  }

  async searchByReference(searchRequest, referenceField, references) {
    searchRequest.filters ??= [];
    const results = {};
    for (const reference of references) {
      searchRequest.filters.push({code: referenceField, operator: Operator.EQUALS, value: reference});
      const bundle = await this.search(searchRequest);
      results[reference] = [];
      for (const entry of bundle.entry ?? []) {
        if (entry.resource) {
          results[reference].push(entry.resource);
        }
      }
      searchRequest.filters.pop();
    }
    return results;
  }

  withTransaction(_callback, _options) {
    throw new Error('Method not implemented.');
  }

  createResourceItem(type, rsrc, id) {
    const versionId = newVersionId();
    if (!id) {
      id = newResourceId();
    }
    const resourceId = toResourceKey(type, id);
    return {
      ...rsrc,
      PK: resourceId,
      SK: versionId,
      GSI1PK: toTypeKey(type),
      GSI1SK: toVersionKey(id, versionId),
      versionId,
      id,
      resourceType: type,
    }
  }
}

export function fromVersionKey(versionKey) {
  if (versionKey.startsWith('RV#')) {
    versionKey = versionKey.substring(3);
  }
  const [resourceId, versionId] = versionKey.split('/');

  if (Boolean(resourceId) && Boolean(versionId)) {
    return [resourceId, versionId]
  }

  return [];
}

export const toVersionKey = (resourceId, versionId) => `RV#${resourceId}/${versionId}`;

export const toResourceKey = (type, id) => `RI#${type}/${id}`;

export const toTypeKey = type => `RT#${type}`;

export const newVersionId = () => ulid()
export const newResourceId = () => ulid()

export const decodeVersionId = (versionId) => decodeTime(versionId)

export const fromResourceKey = key => {
  if (key.startsWith('RV#')) {
    return key.slice(3).split('/')
  }
  return null;
}

export const fromTypeKey = key => {
  if (key.startsWith('RT#')) {
    return key.slice(3)
  }
  return null;
}

export function removeKeys(r) {
  Object.keys(r).filter(k => k.endsWith('PK') || k.endsWith('SK')).forEach((key) => {
    delete r[key]
  })
  return r;
}

export function toResource(rsrc) {
  const result = {
    ...rsrc,
    meta: {
      ...rsrc.meta,
      versionId: rsrc.versionId,
      lastUpdated: (new Date(decodeVersionId(rsrc.versionId))).toISOString(),
    },
  };
  delete result.versionId;
  return result;
}

function chunkArray(arr, stride = 1) {
  const result = [];
  for (let i = 0; i < arr.length; i += stride) {
    result.push(arr.slice(i, Math.min(i + stride, arr.length)));
  }
  return result;
}

// function* chunkArray(arr, stride = 1) {
//   for (let i = 0; i < arr.length; i += stride) {
//     yield arr.slice(i, Math.min(i + stride, arr.length));
//   }
// }
