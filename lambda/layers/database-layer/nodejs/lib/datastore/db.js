import {DynamoDBClient, ReturnValue} from '@aws-sdk/client-dynamodb';
import {
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  ScanCommand,
  UpdateCommand
} from '@aws-sdk/lib-dynamodb';
import {v4 as uuidv4} from 'uuid';
import {DatastoreException, InvalidOperationException, NoSuchEntityException} from "./dbexception.js";
import {tableName} from "./tables.js";

const has = (o, p) => Object.keys(o).includes(p);

export class Datastore {

  constructor(table, options = {}) {
    const {sortKey = null, primaryKey = "id", indices} = options;
    // console.debug("Creating table:", table, sortKey, primaryKey);
    this.table = table;
    this.sortKey = sortKey;
    this.primaryKey = primaryKey;
    this.tableName = tableName(table);
    this.indices = indices ?? []; // TODO Make indices work
    this.dynamo = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
      marshallOptions: {
        convertEmptyValues: true,
        removeUndefinedValues: true,
        convertClassInstanceToMAp: true,
      }
    });
  }

  log(...args) {
    console.log(this.table, ...args)
  }

  //
  // Keys can be in any of the following forms:
  //
  // Simple primary key - "<key value>"
  // Key array          - ["<primary key"]
  //                    - ["<primary key>", "<sort key>"]
  // Key object         - { primaryKey: "<primary key>" }
  //                    - { primaryKey: "<primary key>", sortKey: "<sort key>" }
  //  with index        - { primaryKey: "<primary key>", sortKey: "<sort key>", index: "index name>" }
  //                    - { primaryKey: "<primary key>", sortKey: "<sort key>", index: "index name>", op: "<op> }
  // Data object        - { <primary key name>: "<primary key>", <sort key name>: "<sort key>" }
  //
  expandKey = inputKey => {
    let p = null;
    let s = null;
    let i = null;
    let op = '=';

    if (Boolean(inputKey)) {
      if (Array.isArray(inputKey)) {
        const n = inputKey.length;
        if (n > 0) {
          p = inputKey[0]
          if (n > 1 && Boolean(this.sortKey)) {
            s = inputKey[1]
          }
          if (n > 2) {
            i = inputKey[2]
          }
          if (n > 3) {
            op = inputKey[3]
          }
        }
      } else {
        if (typeof inputKey === 'object') {
          if (has(inputKey, this.primaryKey)) {
            p = inputKey[this.primaryKey];
            if (has(inputKey, this.sortKey)) {
              s = inputKey[this.sortKey];
            }
          } else {
            if (has(inputKey, 'primaryKey')) {
              p = inputKey['primaryKey']
              if (Boolean(this.sortKey) && has(inputKey, 'sortKey')) {
                s = inputKey['sortKey'];
              }
            }
          }
          if (has(inputKey, 'index')) {
            i = inputKey['index'];
          }
          if (has(inputKey, 'op')) {
            op = inputKey['op'];
          }
        } else {
          p = inputKey;
        }
      }
    }
    return [p, s, i, op];
  }

  makeKey = (inputKey) => {
    const [p, s] = this.expandKey(inputKey);

    const k = {
      [this.primaryKey]: `${p}`
    };

    if (this.sortKey && s) {
      k[this.sortKey] = `${s}`
    }

    return k;
  }

  validateKey = (data) => (
    ((this.primaryKey === 'id')
      || has(data, this.primaryKey))
    && (!Boolean(this.sortKey)
      || has(data, this.sortKey)));

  async get(id, by) {
    // await this.ready();
    let response = null;
    console.debug("Get", this.table, id, by);
    const getKey = this.makeKey([id, by]);
    console.debug("Key", getKey);
    try {
      response = await this.dynamo.send(
        new GetCommand({
          TableName: this.tableName,
          Key: getKey,
          ConsistentRead: true,
        })
      );
    } catch (e) {
      console.info("Unexpected exception:", e);
      response = null;
    }
    console.debug("Response:", response);
    if (response && response.Item) {
      response = response.Item;
    } else {
      response = null;
    }
    return response;
    // throw new NoSuchEntityException(`No ${this.table} with key [${id}${by ? ', ' + by : ''} found`)
  }

  async create(data) {
    // await this.ready();
    if (this.primaryKey === 'id' && !has(data, 'id')) {
      data.id = uuidv4();
    }
    console.debug("Creating", this.tableName, data, this.primaryKey, this.sortKey);
    if (this.validateKey(data)) {
      try {
        const response = await this.dynamo.send(
          new PutCommand({
            TableName: this.tableName,
            Item: data,

          })
        );
        console.debug("Datastore - created:", response);
        return await this.get(data[this.primaryKey], this.sortKey ? data[this.sortKey] : null);
      } catch (e) {
        console.debug(this.table, "create error:", e)
        return null;
      }
    } else {
      console.debug("Invalid key in create:", this.table, data);
      throw new InvalidOperationException("Invalid replacement key");
    }
  }

  batchSize = 20;

  async batch_create(data) {
    // await this.ready();
    let result = [];
    try {
      let jobSize = data.length;
      let processed = 0;
      while (jobSize > 0) {
        const batch = data.slice(processed, processed + this.batchSize);
        const batchSize = batch.length;
        const response = await Promise.all(batch.map(async (record) => {
          return await this.create(record);
        }));
        console.debug("Created", batchSize, this.table, "records");
        processed += batchSize;
        jobSize -= batchSize;
        result = result.concat(response);
      }
    } catch (err) {
      console.error("Batch create operation failed", err);
    }
    return result;
  }

  filterKeys(data, excludes = []) {
    return Object.keys(data).filter(k => !(excludes.includes(k)))
  }

  attributeName(keys, k) {
    return `#A${keys.indexOf(k)}`
  }

  valueName(keys, k) {
    return `:a${keys.indexOf(k)}`
  }

  // without(data, excludes) {
  //   return this.filterKeys(Object.keys(data), excludes).reduce((r, k) => ({ ...r, [k]: data[k] }), {})
  // }

  parseExpression(expr, keys) {
    return expr.split(' ').map(p => (p.startsWith('#')
        ? this.attributeName(keys, p.substring(1))
        : (p.startsWith(':')
          ? this.valueName(keys, p.substring(1))
          : p)
    )).join(' ');
  }

  makeExpressionAttributeNames(keys) {
    return keys.map((k, n) => ({
      [`#A${n}`]: k
    }))
  }

  makeExpressionAttributeValues(keys, values) {
    return keys.map((k, n) => ({
      [`:a${n}`]: values[n]
    }))
  }

  makeUpdateExpression(keys, values) {
    return keys.map(k => ([k, values[k]].join('='))).join(',');
  }

  makeUpdateInput(data, deletes = []) {
    const keys = this.filterKeys(data, [
      'id',
      this.primaryKey,
      this.sortKey
    ]);
    return {
      ExpressionAttributeNames: this.makeExpressionAttributeNames(keys),
      ExpressionAttributeValues: this.makeExpressionAttributeValues(keys, data),
      UpdateExpression: this.makeUpdateExpression(keys, data),
      TableName: this.tableName,
      ReturnValues: ReturnValue.ALL_NEW
    }
  }

  async updateWithInput(inp) {
    return await this.dynamo.send(new UpdateCommand({
      TableName: this.tableName,
      ...inp}));
  }

  async update(key, data) {
    console.debug("Updating:", key, data);
    return await this.updateWithInput(this.makeUpdateInput(data));
  }

  makeComplexScan(attrs, expr, values, index) {
    const input = {
      TableName: this.tableName,
      ExpressionAttributeNames: attrs.reduce((ean, a, n) => ({
        ...ean,
        [`#A${n}`]: a
      }), {}),
      ExpressionAttributeValues: attrs.reduce((eav, a, n) => ({
        ...eav,
        [`:a${n}`]: values[n]
      }), {}),
      FilterExpression: expr
    };
    if (index) {
      input.IndexName = index;
    }
    return input;
  }

  makeScan = (attr, op, value, index) => {
    return this.makeComplexScan([attr], `#A0 ${op} :a0`, [value], index);
  }

  async findBy(input) {
    let response = [];

    console.debug("Datastore::all - scan:", input);

    try {
      const result = await this.dynamo.send(
        new ScanCommand(input)
      )
      console.debug("Datastore::scan - result:", result);
      if (result && result.Items) {
        response = result.Items;
      }
    } catch (e) {
      console.error("Datastore::all - query error:", e, input);
      throw new DatastoreException(`Error finding items in ${this.table}: ${e.message}`);
    }

    return response;
  }

  async find(attr, op, value, options = {}) {
    // await this.ready();
    const {index, limit} = options;
    const input = this.makeScan(attr, op, value, index);
    if (limit) {
      input.Limit = limit;
    }

    return await this.findBy(input);
  }

  makeQuery = (key, limit = 0) => {
    const [pk, sk, index, op] = this.expandKey(key);
    const input = {
      TableName: this.tableName,
      ExpressionAttributeNames: {
        "#PK": this.primaryKey,
      },
      ExpressionAttributeValues: {
        ":k": pk
      },
      KeyConditionExpression: "#PK = :k"
    };

    if (index) {
      input.IndexName = index;
    }

    if (this.sortKey && sk) {
      input.ExpressionAttributeNames["#SK"] = this.sortKey;
      input.ExpressionAttributeValues[":sk"] = sk;
      input.KeyConditionExpression += ` AND #SK ${op} :sk`
    }

    if (limit > 0) {
      input.Limit = limit
    }

    return input;
  }

  async every(limit = 0, key = null) {
    // await this.ready();
    const response = {
      items: [],
      count: 0,
    }
    try {
      const result = await this.dynamo.send(
        new ScanCommand({
          TableName: this.tableName,
        })
      );
      console.debug("Scan result:", result);
      if (has(result, 'Count')) {
        response.count = result['Count'];
      }
      if (has(result, 'Items')) {
        response.items = result['Items'];
      }
      if (has(result, 'LastEvaluatedKey')) {
        response.key = result['LastEvaluatedKey'];
      }
    } catch (err) {
      console.error("Datastore::all - query error:", err);
      throw new DatastoreException(`Error reading all items with key ${key} in ${this.table}: ${err.message}`);
    }
    return response;
  }

  async all(key, limit = 0) {
    // await this.ready();
    const input = this.makeQuery(...this.expandKey(key), limit);

    let response = [];

    console.debug("Datastore::all - query:", input);

    try {
      const result = await this.dynamo.send(
        new QueryCommand(input)
      )
      console.debug("Datastore::all - result:", result);
      if (result && result.Items) {
        response = result.Items;
      }
    } catch (e) {
      console.error("Datastore::all - query error:", e, input);
      throw new DatastoreException(`Error reading all items with key ${key} in ${this.table}: ${e.message}`);
    }

    return response;
  }

  async one(key) {
    const result = await this.all(key, 1);
    if (result.length < 1) {
      throw new DatastoreException("No results")
    }
    return result[0];
  }

  async delete(key) {
    console.debug("db - delete:", key);
    const deleteKey = this.makeKey(key);
    console.debug("db - delete:", deleteKey);
    const deleteCommand = new DeleteCommand({
      TableName: this.tableName,
      Key: deleteKey
    });
    return await this.dynamo.send(deleteCommand);
  }
}
