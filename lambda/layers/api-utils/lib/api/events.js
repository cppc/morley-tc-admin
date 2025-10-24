const codeMap = {
  VALIDATION: 400,
  UNAUTHORIZED: 401,
  NOT_FOUND: 404,
  DATASTORE: 500,
  GENERIC: 500,
  CONFLICT: 409,
  INVALID_METHOD: 405,
};

export const errorCodes = Object.keys(codeMap);

export const mapErrorCode = code => ((typeof code === 'string') ? (codeMap[code] ?? 500) : code);

const accessTypeMap = {
  GET: ['Read', 'Viewed'],
  PUT: ['Update', 'Updated'],
  POST: {
    201: ['Create', 'Created'],
    200: ['Search', 'Viewed']
  },
  DELETE: ['Delete', 'Deleted']
};

export const mapAccessType = (method, status) => {
  let accessType = accessTypeMap[method];
  if (accessType) {
    if (Array.isArray(accessType)) {
      accessType = accessType[0];
    } else {
      accessType = accessType[status][0];
    }
  }
  return accessType;
}
