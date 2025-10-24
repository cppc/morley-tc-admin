// import {Datastore} from "../db.js";
import moment from "moment";
import { Table } from 'dynamodb-toolbox/table'
import { Entity } from 'dynamodb-toolbox/entity'
import { item } from 'dynamodb-toolbox/schema/item'
import { string } from 'dynamodb-toolbox/schema/string'
import { number } from 'dynamodb-toolbox/schema/number'
import { boolean } from 'dynamodb-toolbox/schema/boolean'

const userIdSchema = string().key().savedAs('PK')

const UserSchema = item({
  id: string().key().savedAs('userId'),
  firstName: string().required(),
  lastName: string().required(),
  email: string().key(),
  role: string().required(),
  active: boolean().default(false),
  status: string().default('New'),
  phoneNumber: string().default(''),
}).and(prev => ({}));

const UserCodeSchema = item({
  type: string().enum('reset', 'passcode'),
  userId: string().key(),
  expiration: number().default(30),
  units: number().default('minutes'),
  count: number().default(1),
  idle: number().default(30),
  code: string().required(),
});

const UserTable = new Table({
  name: tableName('User'),
  partitionKey: {
    name: 'userId',
    type: 'string'
  },
  sortKey: {
    name: 'itemKey',
    type: 'string'
  },
  indexes: {
    userByEmail: {
      type: 'global',
      partitionKey: {
        name: "email",
        type: 'string'
      }
    }
  }
})

function generateCode() {
  const length = 6;
  const charset = "0123456789";
  let retVal = "";
  for (let i = 0, n = charset.length; i < length; ++i) {
    retVal += charset.charAt(Math.floor(Math.random() * n));
  }
  return retVal;
}

// TODO Just short-circuiting generalization to ObjectRepository or something
// const db = new Datastore("UserProfile");

export class UserCodeRepository {
  constructor() {
    this.db = db;
  }

  async findCode(userId) {
    let existingCodes = await this.db.find('userId', '=', userId);
    if (existingCodes && existingCodes.length > 0) {
      return this.newest(existingCodes);
    }
    return null;
  }

  async getCode(codeId) {
    let result = null;
    const instance = await this.db.get(codeId);
    if (instance) {
      const { id, type, userId, expiration, units, count, limit, idle, createdAt, updatedAt, code } = instance;
    }
  }

  newest(codes) {
    return codes.toSorted((a, b) => ((a.createdAt < b.createdAt) ? 1 : -1)).shift()
  }
}

export class UserCode {
  constructor(db, instance) {
    this.db = db;

    if (instance) {
      this.type = instance.type; // TODO This should be specialized
      this.userId = userId;
      this.expiration = expiration;
      this.units = units;
      this.count = count;
      this.idle = idle;
      this.createdAt = this.updatedAt = moment().format();
      this.instance = null;
      this.code = generateCode();
    }
  }

  from(instance) {
    const { id, type, userId, expiration, units, count, limit, idle, createdAt, updatedAt, code } = instance;
  }

  createdTimestamp() {
    const now = moment().format();
    return {
      createdAt: now,
      updatedAt: now,
    }
  }

  updatedTimestamp() {
    const now = moment().format();
    return {
      updatedAt: now,
    }
  }

  async getInstance() {
    if (this.instance) {
      return this.instance;
    }
    this.instance = await db.create({
      code: this.generateCode(),
      expiration: this.expiration,
      units: this.units,
      idle: this.idle,
      ...this.createdTimestamp(),
      count: this.count,
      userId: this.userId,
      type: this.type,
    })
  }

  async create() {
    this.createdAt = moment();

  }

  isValid() {
    return (!this.isDisabled() && !this.isExpired())
  }

  isExpired() {
    return moment().isAfter(this.expiresAt())
  }

  expiresAt() {
    return moment(this.createdAt).add(this.expiration, this.units);
  }

  status() {
    if (this.isExpired()) {
      return [false, 'has expired'];
    }
    if (this.isDisabled()) {
      return 'is disabled';
    }
    if (this.count <= 0) {
      return 'has expired';
    }
    return `expires ${moment(this.expiresAt()).diff(moment()).humanize(true)}`;
  }

  isDisabled() {
    return (
      moment().isAfter(moment(this.createdAt).add(this.idle, 'seconds'))
      && moment().isBefore(moment(this.lastUpdatedAt).add(this.idle, 'seconds'))
    )
  }

}

export class ResetCode extends UserCode {}
export class PassCode extends UserCode {}
