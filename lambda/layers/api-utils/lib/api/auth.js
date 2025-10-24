import {UnauthorizedException} from "./util/error.js";
import {STATUS_LOGGED_IN} from '/opt/lib/datastore/admindb.js';

export const SYS_ADMIN = {
  isAdmin: 'Admin',
  isSysAdmin: 'SystemAdmin'
};
export const CLINICIAN = 'Clinician';

const checkRole = (user, rule) => {
  console.debug("check role:", user, rule);
  if (typeof rule === 'string') {
    return rule === user.role;
  } else if (typeof rule === 'function') {
    return rule(user);
  } else if (Array.isArray(rule)) {
    return rule.some(r => checkRole(user, r));
  } else if (typeof rule === 'object') {
    return (rule[user.role] && checkRole(user, rule[user.role]));
  } else {
    return Boolean(rule)
  }
}

const checkStatus = (user, status) => {
  console.debug("check status:", user, status);
  if (typeof status === 'string') {
    return (user.status === status)
  } else if (typeof status === 'function') {
    return status(user)
  } else if (typeof status === 'object') {
    return checkStatus(status[user.status])
  } else if (Array.isArray(status)) {
    return status.some(s => checkStatus(s))
  } else {
    return Boolean(status);
  }
}

const checkRule = (user, rule, context = {}) => {
  console.debug("check rule:", user, rule);
  if (typeof rule === 'string') {
    return checkRole(user, rule)
  } else if (typeof rule === 'function') {
    return rule(user, context)
  } else if (Array.isArray(rule)) {
    return rule.every(r => checkRule(user, r, context))
  } else if (typeof rule === 'object') {
    if (rule.role) {
      if (checkRole(user, rule.role)) {
        if (rule.status) {
          return checkStatus(user, rule.status)
        }
        return true
      }
      return false
    }
    if (rule.status) {
      return checkStatus(user, rule.status)
    }
    return Object.values(rule).some(r => checkRule(user, r, context))
  } else {
    return Boolean(rule)
  }
}

export const isAuthenticated = (user, rule, context = {}) => {
  console.debug("is authenticated:", user, rule);
  if (user) {
    if (user._dev) { // TODO This should be imported or something
      console.warn("************ Dev user");
      return true;
    }
    if (rule) {
      if (checkRule(user, rule, context)) {
        return true
      }
    } else {
      return true
    }
  }
  throw new UnauthorizedException("unauthenticated")
}

export const isLoggedIn = (rule) => {
  console.debug("is logged in:", rule);
  let liRule = {status: STATUS_LOGGED_IN};
  if (rule) {
    liRule = [rule, liRule]
  }
  return liRule;
}

export const isAdminOrUser = () => {
  return [
    {
      status: STATUS_LOGGED_IN
    },
    {
      isAdmin: SYS_ADMIN,
      isSameUser: (u, r) => {
        console.debug("is same user:", u, r);
        return (u.id === r.params.userId);
      }
    }
  ];
}
