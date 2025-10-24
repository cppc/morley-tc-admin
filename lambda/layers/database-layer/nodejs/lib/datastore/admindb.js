import moment from "moment";
import {Datastore} from "./db.js";
import {DatastoreException, InvalidOperationException, NoSuchEntityException, ConflictException} from "./dbexception.js";
// import {User} from "../../../api/lib/resources/User.js";
import {sendIt} from "/opt/lib/api/index.mjs";

const adminAppUrlBase = process.env.ADMIN_URL;
const patientAppUrlBase = process.env.PATIENT_URL;
const adminAppId = 'admin-fe';
const patientAppId = 'patient-fe';

const appUrlMap = {
  [adminAppId]: adminAppUrlBase,
  [patientAppId]: patientAppUrlBase,
}

export const STATUS_NEW = 'New',
  STATUS_CODE_VALID = 'Invited-Code-Valid',
  STATUS_CODE_EXPIRED = 'Invited-Code-Expired',
  STATUS_CODE_SUCCESS = 'Invited-Code-Success',
  STATUS_CODE_FAIL = 'Invited-Code-Fail',
  STATUS_LOCKED = 'Locked-Out',
  STATUS_DELETED = 'Deleted',
  STATUS_LOGGED_IN = 'Logged-In',
  STATUS_LOGGING_IN = 'Logging-In',
  STATUS_LOGGED_OUT = 'Logged-Out';

const userStates = {
  [STATUS_NEW]: {
    'sendInvite': STATUS_CODE_VALID,
    'update': STATUS_NEW,
    'delete': STATUS_DELETED,
  },
  [STATUS_CODE_VALID]: {
    'sendInvite': STATUS_CODE_VALID,
    'validateCode': {
      fail: {
        handler: () => {
        },
        final: STATUS_CODE_FAIL
      },
      success: STATUS_CODE_SUCCESS,
      expired: STATUS_CODE_EXPIRED,
    },
  },
  [STATUS_CODE_FAIL]: {
    'sendInvite': STATUS_CODE_VALID,
  },
  [STATUS_CODE_EXPIRED]: {
    'sendInvite': STATUS_CODE_VALID,
  },
  [STATUS_CODE_SUCCESS]: {
    'setPassword': STATUS_LOGGED_OUT,
  },
  [STATUS_LOGGED_OUT]: {
    'login': ({code}) => {
      if (code.isValid()) {
        return STATUS_LOGGED_IN;
      }
      if (code.isExpired()) {
        return STATUS_LOGGED_OUT;
      }
    }
  },
}

export class AdminDatastore {
  constructor({
                systemEmailAddress = "support@morleymedical.com",
                codeExpirationTime = 30,
                codeExpirationUnits = 'minutes',
                passcodeExpirationTime = 5,
                passcodeExpirationUnits = 'minutes',
                passcodeValidTimes = 3
              } = {}) {
    this.users = new Datastore("User");
    this.codes = new Datastore("UserCode");
    this.config = new Datastore("SystemProperty");
    this.profile = new Datastore("UserProfile", {
      primaryKey: 'userId'
    });
    this.systemEmailAddress = systemEmailAddress;
    this.codeExpirationTime = codeExpirationTime;
    this.codeExpirationUnits = codeExpirationUnits;
    this.passcodeExpirationUnits = passcodeExpirationUnits;
    this.passcodeExpirationTime = passcodeExpirationTime;
    this.passcodeValidTimes = passcodeValidTimes;
  }

  async getConfiguration() {
    return await this.config.every();
  }

  async updateConfiguration(props) {
    return Promise.all(Object.keys(props).map(async prop => {
      return Promise.resolve(prop);
    }))
  }

  ///////////////////////////////////////////////
  // User Management API
  ///////////////////////////////////////////////

  async getUsers() {
    const result = await this.users.every();
    console.debug("Found users:", result);
    return result.items;
  }

  async loginUser(user, code, appId) {
    console.debug("login user:", user, code);
    if (user) {
      if (user && this.isIn(
        user.status,
        [STATUS_CODE_FAIL, STATUS_CODE_EXPIRED, STATUS_LOGGED_IN, STATUS_LOGGED_OUT, STATUS_LOGGING_IN])) {
        if (code) {
          return await this.validatePasscode(user, code);
        }
        return await this.sendLoginPasscode(user.id, appId)
      }
    }
    throw new InvalidOperationException("User cannot log in");
  }

  async logoutUser(user) {
    console.debug("Log out:", user);
    if (user) {
      if (user && this.isIn(user.status, [STATUS_LOGGED_IN, STATUS_LOGGED_OUT])) {
        const updatedUser = await this.users.update(user.id, {status: STATUS_LOGGED_OUT})
        console.debug("updated user:", updatedUser);
        return updatedUser;
      }
    }
    throw new InvalidOperationException("User cannot log out");
  }

  async setUserPassword(user, appId) {
    if (user) {
      if (user.status === STATUS_CODE_SUCCESS) {
        if (user.active) {
          return await this.sendPasswordResetNotification(user.id, appId)
        } else {
          return await this.sendSignupConfirmation(user.id, appId);
        }
      }
      throw new InvalidOperationException("Cannot set password for user", user.id);
    }
    throw new NoSuchEntityException("No such user");
  }

  async createUser(userData) {
    console.debug("Admin: create user - ", userData);
    if (userData && this.validUserData(userData)) {
      const existing = await this.getUserByEmail(userData.email);
      if (existing) {
        console.debug("Existing user:", existing);
        throw new DatastoreException('CONFLICT', `User ${userData.email} already exists.`)
      }
      return await this.users.create({
        ...this.validCreate(userData, this.userFields)
      });
    }
    throw new InvalidOperationException("Cannot create user");
  }

  async getUser(userId) {
    return await this.users.get(userId);
  }

  async getUserByEmail(email) {
    const result = await this.users.find("email", "=", email);
    if (result.length && result.length > 0) {
      return result[0];
    }
    return null;
  }

  async updateUser(id, user) {
    let response = null;
    if (id && user) {
      const existing = await this.users.get(id);
      if (existing) {
        const update = this.validUpdate(user, existing, this.userFields);
        try {
          response = await this.users.update(id, update);
        } catch (dbError) {
          console.error("Error updating user", dbError);
          throw new DatastoreException(dbError);
        }
        return response;
      }
    }
    throw new NoSuchEntityException("Updating")
  }

  async deleteUser(userId) {
    console.debug("Admin DB - delete:", userId);
    if (userId) {
      return await this.users.delete(userId);
    }
    throw new NoSuchEntityException("Deleting")
  }

  //
  // Validation
  //
  pickFields(obj, keys, defaults = {}) {
    const result =  keys.filter(k => ((obj[k] !== undefined) || (defaults[k] !== undefined))).reduce((r, k) => ({
      ...r,
      [k]: (obj[k] === undefined) ? defaults[k] : obj[k]
    }), {});
    console.debug("pick fields:", obj, keys, defaults, result);
    return result;
  }

  defaults(schema) {
    const result =  Object.keys(schema).reduce((d, k) => {
      console.debug("check def:", d, k, schema[k].default);
      return schema[k].default !== undefined ? {
        ...d,
        [k]: schema[k].default,
      } : d;
    }, {});
    console.debug("defaults:", schema, result);
    return result;
  }

  validUpdate(a, b, schema) {
    const validKeys = Object.keys(schema).filter(k => (
      !((schema[k].readonly || schema[k].primaryKey || schema[k].sortKey || schema[k].generated) && (a[k] !== b[k]))
    ));
    console.debug("Validate update:", a, b, schema, validKeys);
    return this.pickFields(a, validKeys);
  }

  validCreate(obj, schema) {
    const schemaKeys = Object.keys(schema);
    const result = this.pickFields(obj, schemaKeys.filter(k => (
      !(schema[k].generated)
    )), this.defaults(schema));
    console.debug("valid create:", obj, result);
    return result;
  }

  hasRequired(data, fields) {
    return Object.keys(fields).reduce((hr, fk) => {
      if (hr) {
        const field = fields[fk];
        return !(field.required && (data[fk] === undefined))
      }
      return false;
    }, true);
  }

  isIn(value, valid) {
    return valid.includes(value)
  }

  fieldChanged(a, b, f) {
    if (a && b && f) {
      if (Array.isArray(a[f])) {
        if (Array.isArray(b)) {
          return a[f].some(af => af !== b[f])
        }
        return true;
      }
      return (a[f] !== b[f])
    }
    return a === b
  }

  changed(a, b, fields) {
    return Object.keys(fields).reduce((hc, fk) => {
      return hc || !(fields[fk].readonly && this.fieldChanged(a, b, fk))
    }, false)
  }

  userFields = {
    'id': {
      primaryKey: true,
      generated: true,
    },
    'firstName': {
      required: true,
    },
    'lastName': {
      required: true,
    },
    'email': {required: true, readonly: true},
    'role': {required: true},
    'active': {default: false},
    'status': {default: 'New', readonly: true},
    'phoneNumber': {default: ''}
  };

  validUserData(userData, existing) {
    console.debug("Validate:", userData);
    if (userData && this.hasRequired(userData, this.userFields)) {
      console.debug("Validate: has required");
      userData = this.filterData(userData, this.userFields);
      if (existing) {
        if (this.changed(userData, existing, this.userFields)) {
          return false;
        }
      }
      console.debug("Validate: is valid");
      return true;
    }
    console.debug("Validate: not valid");
    return false;
  }

  filterData(resourceData, schema) {
    return Object.keys(schema).reduce((f, d) => {
      return {
        ...f,
        [d]: resourceData[d],
      }
    }, {});
  }

  //
  // UserCodes
  //
  generateCode(charset = "0123456789", length = 6) {
    let retVal = "";
    for (let i = 0, n = charset.length; i < length; ++i) {
      retVal += charset.charAt(Math.floor(Math.random() * n));
    }
    return retVal;
  }

  async getCode(codeId) {
    return await this.codes.get(codeId);
  }

  isExpired(code) {
    console.debug("isExpired?", code, moment(code.createdAt), this.expiresAt(code), moment().isAfter(this.expiresAt(code)));
    return (moment().isAfter(this.expiresAt(code)))
  }

  isDisabled(code) {
    const now = moment();
    console.debug("isDisabled?", code, now,
      code.createdAt, code.updatedAt,
      now.isBefore(moment(code.createdAt).add(code.idle, 'seconds')),
      now.isBefore(moment(code.updatedAt).add(code.idle, 'seconds')));
    return (
      // Code is disabled for idle period after create and after update
     now.isBefore(moment(code.createdAt).add(code.idle, 'seconds'))
     || now.isBefore(moment(code.updatedAt).add(code.idle, 'seconds'))
    )
  }

  isValid(code) {
    return (code && !this.isDisabled(code) && !this.isExpired(code))
  }

  async createCode(userId, type, expiration, units, count = 1, idle = 30) {
    const now = moment();
    return await this.codes.create({
      code: this.generateCode(),
      expiration,
      units,
      idle,
      createdAt: now.format(),
      updatedAt: now.format(),
      count,
      userId,
      type,
    });
  }

  expiresAt(code) {
    return moment(code.createdAt).add(code.expiration, code.units)
  }

  codeStatus(userCode) {
    if (userCode) {
      if (this.isExpired(userCode)) {
        return [false, 'has expired'];
      }
      if (this.isDisabled(userCode)) {
        return 'is disabled';
      }
      if (userCode.count <= 0) {
        return 'has expired';
      }
      return `valid`;
    }
    return false;
  }

  async findCode(userId) {
    let existingCodes = await this.codes.find('userId', '=', userId);
    if (existingCodes) {
      // existingCodes = existingCodes.filter(this.validCode);
      if (existingCodes.length > 0) {
        return existingCodes[0];
      }
    }
    return null;
  }

  async codeRegistration(codeId) {
    console.debug("Register code with ID:", codeId);
    const code = await this.getCode(codeId);
    console.debug("Register code:", code);
    if (code) {
      const user = await this.getUser(code.userId);
      console.debug("Register code for user:", user, moment().isBefore(code.expires));
      return {
        email: user.email,
        status: this.codeStatus(code),
        type: code.type,
        valid: this.isValid(code),
      }
    } else {
      return {valid: false}
    }
  }

  async validatePasscode(user, enteredCode) {
    console.debug("Validate code for:", user, enteredCode);
    if (user && enteredCode) {
      let userCode = await this.findCode(user.id);
      console.debug("Validate passcode :", userCode);
      if (userCode) {
        const codeId = userCode.id;
        console.debug("Validate passcode for user:", user);
        if (user.status === STATUS_LOGGING_IN) {
          const userId = user.id;
          const {code, count} = userCode;

          if (this.isDisabled(userCode)) {
            console.log("Resend within idle time");
            throw new ConflictException("Code is disabled.")
          }

          if (this.isExpired(userCode)) {
            console.debug("Code expired:", userCode);
            user = await this.users.update(userId, {status: STATUS_LOGGED_OUT, active: true});
            await this.codes.delete(codeId);
          } else {
            if (enteredCode === code) {
              console.debug("Code matched:", userCode, user);
              user = await this.users.update(userId, {status: STATUS_LOGGED_IN, active: true});
              await this.codes.delete(codeId);
              console.debug("Updates:", user);
            } else {
              console.debug("Code failed:", userCode);
              if (count === 1) {
                await this.codes.delete(codeId);
                user = await this.users.update(userId, {status: STATUS_LOCKED, active: false})
              } else {
                userCode = await this.codes.update(codeId, {
                  count: count - 1,
                  updatedAt: moment().format(),
                });
              }
              console.debug("Updates:", user, userCode);
            }
          }
          return user;
        }
      } else {
        throw new NoSuchEntityException(`No code for user ${user.id} with status: ${user.status}`)
      }
    }
    throw new InvalidOperationException("Invalid request");
  }

  async validateCode(codeId, enteredCode) {
    console.debug("Validate code with ID:", codeId, enteredCode);
    if (codeId && enteredCode) {
      let userCode = await this.getCode(codeId);
      console.debug("Validate code :", userCode);
      if (userCode && userCode.userId) {
        let user = await this.users.get(userCode.userId);
        console.debug("Validate code for user:", user);
        let finalStatus;
        if (user && user.status === STATUS_CODE_VALID) {
          const userId = user.id;
          const {code, count} = userCode;
          if (this.isValid(userCode)) {
            if (enteredCode === code) {
              console.debug("Code succeeded:", userCode, user);
              await this.codes.delete(codeId);
              finalStatus = STATUS_CODE_SUCCESS;
            } else {
              console.debug("Code failed:", userCode);
              if (count === 1) {
                await this.codes.delete(codeId);
                user = this.users.update(userId, {status: STATUS_CODE_FAIL, active: false})
              } else {
                await this.codes.update(codeId, {
                  count: count - 1,
                  updatedAt: moment().format(),
                });
              }
              finalStatus = STATUS_CODE_FAIL;
            }
          } else {
            console.debug("Code expired:", userCode);
            await this.codes.delete(codeId);
            finalStatus = STATUS_CODE_EXPIRED;
          }
          user = await this.users.update(userId, {
            status: finalStatus
          });
          return user;
        } else {
          throw new NoSuchEntityException(`No code for user ${userCode.userId} with status: ${user.status}`)
        }
      }
    }
    return null;
  }

  //
  // Notification messages
  //
  async sendEmailMessage(email, msg) {
    console.debug("Sending to:", email, msg);
    try {
      await sendIt(
        this.systemEmailAddress,
        email,
        msg.subject,
        msg.body
      )
    } catch (e) {
      console.error(`Failed to send email`, e);
      throw new DatastoreException("Failed to send invite.");
    }
  }

  async createResetCode(userId) {
    return await this.createCode(userId, 'reset', this.codeExpirationTime, this.codeExpirationUnits);
  }

  async createPasscode(userId) {
    return await this.createCode(userId, 'passcode', this.passcodeExpirationTime, this.passcodeExpirationUnits, this.passcodeValidTimes);
  }

  messageTypes = {
    INVITE: {
      subject: "Welcome to PRIMO!",
      greeting: "You have been invited to PRIMO",
      linkStep: "finish creating your account",
    },
    RESEND: {
      subject: "PRIMO Registration Code",
      greeting: "You have requested a new registration code",
      linkStep: "finish creating your account",
    },
    REQUEST_RESET: {
      subject: "PRIMO Password reset requested",
      greeting: "We have received a request to reset your password.\n" +
        "If you did not make this request, please contact your PRIMO administrator.",
      linkStep: "finish resetting your password",
    },
    CONFIRM_RESET: {
      subject: "PRIMO Password Changed",
      greeting: "Your PRIMO password has been changed.\n",
      message: "If you did not make this request, please contact your PRIMO administrator.",
    },
    CONFIRM_SIGNUP: {
      subject: "PRIMO Account Setup Completed",
      greeting: "Your new PRIMO account has been created and activated.",
      linkStep: "log in to your account",
      nextStep: "enter your username and password."
    },
    LOGIN_PASSCODE: {
      subject: "Verify your identity",
      greeting: "Use this one-time passcode to verify your identity.",
      codeExpirationTime: this.passcodeExpirationTime,
      codeExpirationUnits: this.passcodeExpirationUnits,
    }
  }

  formatVerifyLink(code, appId) {
    console.debug("create link:", code, appId, appUrlMap[appId]);
    return (
      "https://" +
      appUrlMap[appId] +
      `/verify-code?codeId=${code.id}`
    )
  }

  formatResetCodeMessage(code, type, appId) {
    return (
      "Temporary code: " + code.code + "\n" +
      "The passcode will be valid for " +
      this.codeExpirationTime.toString() + " " + this.codeExpirationUnits + "\n\n" +
      (type.linkStep ? this.formatVerifyLink(code, appId) + "\n\n" : "") +
      "Do not share this code with anyone."
    )
  }

  async buildEmailMessage(type, appId, user, code) {
    console.debug("Type:", type, appId, this.messageTypes[type]);
    type = this.messageTypes[type];
    if (type) {
      return {
        subject: type.subject,
        body: `${type.greeting}\n\n` +
          (type.linkStep
            ? `Click the link below to ${type.linkStep}, and when prompted, ` +
              `${code ? "enter your temporary code" : type.nextStep}.` + "\n\n"
            : "") +
            `${code ? this.formatResetCodeMessage(code, type, appId) : type.message}` + "\n\n"
      }
    }
  }

  async sendUserNotification(userId, appId, type, finalStatus, updates) {
    console.debug("Send user notification:", userId, appId, type, finalStatus);
    let user = await this.getUser(userId);
    if (user) {
      let code = null;
      if (finalStatus === STATUS_CODE_VALID) {
        code = await this.createResetCode(user.id);
        console.debug("Created reset code:", code);
      } else if (finalStatus === STATUS_LOGGING_IN) {
        code = await this.createPasscode(user.id);
        console.debug("Created one-time pass code:", code);
      }
      await this.sendEmailMessage(user.email, await this.buildEmailMessage(type, appId, user, code));
      if (finalStatus) {
        user = await this.users.update(userId, {
          ...(updates ?? {}),
          status: finalStatus,
        }); // TODO Status update should be a method
        console.debug("User updated:", user);
      }
      return user; // TODO Return the code?
    }
    throw new InvalidOperationException("Invalid email send.")
  }

  //
  // User flow notifications
  //
  async sendRegistration(userId, appId, type) {
    console.debug("send reg", userId, appId, type);
    const user = await this.getUser(userId);
    console.debug("user:", user);
    if (user) {
      const existingCode = await this.findCode(userId);
      console.debug("existing code:", existingCode);
      if (existingCode) {
        if (!this.isExpired(existingCode)) {
          console.debug("valid code:", existingCode.createdAt, moment().format())
          if (this.isDisabled(existingCode)) {
            console.log("Resend within idle time");
            throw new ConflictException("Recent code exists.")
          }
        } else {
          this.codes.delete(existingCode.id);
        }
      }
      return await this.sendUserNotification(userId, appId, type, STATUS_CODE_VALID);
    }
    throw new NoSuchEntityException("No such user")
  }

  // API
  async sendInvite(userId, appId) {
    return await this.sendRegistration(userId, appId, 'INVITE');
  }

  // API
  async sendResend(userId, appId) {
    return await this.sendRegistration(userId, appId, 'RESEND');
  }

  // API
  async sendPasswordResetRequestedNotification(userId, appId) {
    return await this.sendUserNotification(userId, appId, 'REQUEST_RESET', STATUS_CODE_VALID);
  }

  async sendPasswordResetNotification(userId, appId) {
    return await this.sendUserNotification(userId, appId, 'CONFIRM_RESET', STATUS_LOGGED_OUT);
  }

  async sendSignupConfirmation(userId, appId) {
    return await this.sendUserNotification(userId, appId, 'CONFIRM_SIGNUP', STATUS_LOGGED_OUT, {
      active: true,
    });
  }

  async sendLoginPasscode(userId, appId) {
    return await this.sendUserNotification(userId, appId, "LOGIN_PASSCODE", STATUS_LOGGING_IN)
  }

  async getUserProfile(userId) {
    const prof = await this.profile.all({userId});
    console.debug("profile:", prof);
    return prof.map(p => ({
      appID: p.appId,
      roleId: p.roleId,
      key: p.key,
      value: p.value,
    }));
  }

  async cleanup() {
    console.log("----------- Start code cleanup -----------")
    let key = null;
    let expiredCodes = [];
    let orphanedCodes = [];
    let expiredUsers = [];
    do {
      const codes = await this.codes.every(100, key);
      console.debug("codes:", codes);
      if (codes && codes.count > 0) {
        key = codes.key;
        expiredCodes = codes.items.filter(c => this.isExpired(c));
        const codeUsers = await Promise.all(
          codes.items.map(async (c) => {
            return {
              code: c.id,
              user: await this.users.get(c.userId)
            }
          })
        );
        orphanedCodes = codeUsers.filter(uc => !Boolean(uc.user)).map(fc => fc.id);
        console.debug("orphaned codes:", orphanedCodes);
        await Promise.all(orphanedCodes.map(async (oc) => { return await this.codes.delete(oc.id) }));

        expiredUsers = await Promise.all(
          expiredCodes.map(async (ec) => {
            let userStatus = STATUS_CODE_EXPIRED;
            if (ec.type === 'passcode') {
              userStatus = STATUS_LOGGED_OUT
            }
            await this.codes.delete(ec.id)
            return await this.users.update(ec.userId, {status: userStatus})
          })
        );
        console.log("Expired user codes:", expiredUsers.map(u => u.id));
      } else {
        key = null;
      }
    } while (key);
    return {
      expiredUsers,
    }
  }
}
