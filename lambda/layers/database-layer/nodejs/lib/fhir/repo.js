import {
  allOk,
  badRequest,
  created,
  deepClone,
  evalFhirPath,
  generateId,
  globalSchema,
  matchesSearchRequest,
  multipleMatches,
  normalizeOperationOutcome,
  notFound,
  OperationOutcomeError,
  Operator,
  preconditionFailed,
  stringify,
} from '@medplum/core';
import { applyPatch } from 'rfc6902';

/**
 * Repository mode values.
 */
export const RepositoryMode = Object.freeze({
  READER: 'reader',
  WRITER: 'writer',
});

/**
 * The FhirRepository class defines the methods that are required to implement a FHIR repository.
 * A FHIR repository is responsible for storing and retrieving FHIR resources.
 * It is used by the FHIR router to implement the FHIR REST API.
 * The primary implementations at this time are:
 *  1. MemoryRepository - A repository that stores resources in memory.
 *  2. Server Repository - A repository that stores resources in a relational database.
 * Additionally, several convenience method implementations are provided to offer advanced functionality on top of the
 * basic operations.
 */
export class FhirRepository {
  /**
   * Sets the repository mode.
   * In general, it is assumed that repositories will start in "reader" mode,
   * and that the mode will be changed to "writer" as needed.
   * It is recommended that the repository use "reader" opportunistically,
   * but after using "writer" once it should use "writer" exclusively.
   * @param {('reader'|'writer')} _mode
   */
  setMode(mode) {
    throw new Error('Not implemented');
  }

  /**
   * Creates a FHIR resource.
   * @param {object} resource
   * @param {{ assignedId?: boolean }} [options]
   * @returns {Promise<object>}
   */
  createResource(resource, options) {
    throw new Error('Not implemented');
  }

  /**
   * Generates a new unique ID for a resource.
   * @returns {string}
   */
  generateId() {
    throw new Error('Not implemented');
  }

  /**
   * Reads a FHIR resource by ID.
   * @param {string} resourceType
   * @param {string} id
   * @returns {Promise<object>}
   */
  readResource(resourceType, id) {
    throw new Error('Not implemented');
  }

  /**
   * Reads a FHIR resource by reference.
   * @param {{ reference?: string }} reference
   * @returns {Promise<object>}
   */
  readReference(reference) {
    throw new Error('Not implemented');
  }

  /**
   * Reads a collection of FHIR resources by reference.
   * @param {Array<{ reference?: string }>} references
   * @returns {Promise<Array<object|Error>>}
   */
  readReferences(references) {
    throw new Error('Not implemented');
  }

  /**
   * Returns resource history.
   * @param {string} resourceType
   * @param {string} id
   * @returns {Promise<{ resourceType: 'Bundle', type: 'history', entry?: Array<{resource: object}> }>}
   */
  readHistory(resourceType, id) {
    throw new Error('Not implemented');
  }

  /**
   * Reads a FHIR resource version.
   * @param {string} resourceType
   * @param {string} id
   * @param {string} vid
   * @returns {Promise<object>}
   */
  readVersion(resourceType, id, vid) {
    throw new Error('Not implemented');
  }

  /**
   * Updates a FHIR resource.
   * @param {object} resource
   * @param {{ ifMatch?: string }} [options]
   * @returns {Promise<object>}
   */
  updateResource(resource, options) {
    throw new Error('Not implemented');
  }

  /**
   * Deletes a FHIR resource.
   * @param {string} resourceType
   * @param {string} id
   * @returns {Promise<void>}
   */
  deleteResource(resourceType, id) {
    throw new Error('Not implemented');
  }

  /**
   * Patches a FHIR resource.
   * @param {string} resourceType
   * @param {string} id
   * @param {Array<object>} patch JSONPatch operations
   * @returns {Promise<object>}
   */
  patchResource(resourceType, id, patch) {
    throw new Error('Not implemented');
  }

  /**
   * Searches for FHIR resources.
   * @param {object} searchRequest
   * @returns {Promise<{ resourceType: 'Bundle', type: 'searchset', entry?: Array<{resource: object}>, total?: number }>}
   */
  search(searchRequest) {
    throw new Error('Not implemented');
  }

  /**
   * Searches by reference.
   * @param {object} searchRequest
   * @param {string} referenceField
   * @param {string[]} references
   * @returns {Promise<Record<string, object[]>>}
   */
  searchByReference(searchRequest, referenceField, references) {
    throw new Error('Not implemented');
  }

  /**
   * Runs a callback function within a transaction.
   * @template TResult
   * @param {(client: any) => Promise<TResult>} callback
   * @param {{ serializable?: boolean }} [options]
   * @returns {Promise<TResult>}
   */
  withTransaction(callback, options) {
    throw new Error('Not implemented');
  }

  /**
   * Convenience: search() but returns first resource or undefined.
   * @param {object} searchRequest
   * @returns {Promise<object|undefined>}
   */
  async searchOne(searchRequest) {
    const bundle = await this.search({ ...searchRequest, count: 1 });
    return bundle.entry?.[0]?.resource;
  }

  /**
   * Convenience: search() but returns array of resources.
   * @param {object} searchRequest
   * @returns {Promise<object[]>}
   */
  async searchResources(searchRequest) {
    const bundle = await this.search(searchRequest);
    return bundle.entry?.map((e) => e.resource) ?? [];
  }

  /**
   * Conditional create.
   * @param {object} resource
   * @param {object} search
   * @param {{ assignedId?: boolean }} [options]
   * @returns {Promise<{ resource: object, outcome: object }>}
   */
  async conditionalCreate(resource, search, options) {
    if (search.resourceType !== resource.resourceType) {
      throw new OperationOutcomeError(badRequest('Search type must match resource type for conditional update'));
    }

    search.count = 2;
    search.sortRules = undefined;

    return this.withTransaction(
      async () => {
        const matches = await this.searchResources(search);
        if (matches.length === 1) {
          const existing = matches[0];
          if (!options?.assignedId && resource.id && resource.id !== existing.id) {
            throw new OperationOutcomeError(
              badRequest('Resource ID did not match resolved ID', resource.resourceType + '.id')
            );
          }
          return { resource: matches[0], outcome: allOk };
        } else if (matches.length > 1) {
          throw new OperationOutcomeError(multipleMatches);
        }

        resource = await this.createResource(resource, options);
        return { resource, outcome: created };
      },
      { serializable: true }
    );
  }

  /**
   * Conditional update.
   * @param {object} resource
   * @param {object} search
   * @param {{ assignedId?: boolean, ifMatch?: string }} [options]
   * @returns {Promise<{ resource: object, outcome: object }>}
   */
  async conditionalUpdate(resource, search, options) {
    if (search.resourceType !== resource.resourceType) {
      throw new OperationOutcomeError(badRequest('Search type must match resource type for conditional update'));
    }

    search.count = 2;
    search.sortRules = undefined;

    return this.withTransaction(
      async () => {
        const matches = await this.searchResources(search);
        if (matches.length === 0) {
          if (resource.id && !options?.assignedId) {
            throw new OperationOutcomeError(
              badRequest('Cannot perform create as update with client-assigned ID', resource.resourceType + '.id')
            );
          }
          resource = await this.createResource(resource, options);
          return { resource, outcome: created };
        } else if (matches.length > 1) {
          throw new OperationOutcomeError(multipleMatches);
        }

        const existing = matches[0];
        if (resource.id && resource.id !== existing.id) {
          throw new OperationOutcomeError(
            badRequest('Resource ID did not match resolved ID', resource.resourceType + '.id')
          );
        }

        resource.id = existing.id;
        resource = await this.updateResource(resource, options);
        return { resource, outcome: allOk };
      },
      { serializable: true }
    );
  }

  /**
   * Conditional delete.
   * @param {object} search
   * @returns {Promise<void>}
   */
  async conditionalDelete(search) {
    search.count = 2;
    search.sortRules = undefined;

    await this.withTransaction(async () => {
      const matches = await this.searchResources(search);
      if (matches.length > 1) {
        throw new OperationOutcomeError(multipleMatches);
      } else if (!matches.length) {
        return;
      }

      const resource = matches[0];
      await this.deleteResource(resource.resourceType, resource.id);
    });
  }
}

/**
 * In-memory repository implementation.
 */
export class MemoryRepository extends FhirRepository {
  constructor() {
    super();
    this.resources = new Map();
    this.history = new Map();
  }

  clear() {
    this.resources.clear();
    this.history.clear();
  }

  setMode(mode) {
    // MemoryRepository ignores reader/writer mode
  }

  async createResource(resource) {
    const result = JSON.parse(stringify(resource));

    if (!result.id) {
      result.id = this.generateId();
    }
    if (!result.meta) {
      result.meta = {};
    }
    if (!result.meta.versionId) {
      result.meta.versionId = generateId();
    }
    if (!result.meta.lastUpdated) {
      result.meta.lastUpdated = new Date().toISOString();
    }

    const { resourceType, id } = result;

    let resources = this.resources.get(resourceType);
    if (!resources) {
      resources = new Map();
      this.resources.set(resourceType, resources);
    }
    resources.set(id, result);

    let resourceTypeHistory = this.history.get(resourceType);
    if (!resourceTypeHistory) {
      resourceTypeHistory = new Map();
      this.history.set(resourceType, resourceTypeHistory);
    }
    let resourceHistory = resourceTypeHistory.get(id);
    if (!resourceHistory) {
      resourceHistory = [];
      resourceTypeHistory.set(id, resourceHistory);
    }
    resourceHistory.push(result);

    return deepClone(result);
  }

  generateId() {
    return generateId();
  }

  updateResource(resource, options) {
    if (!resource.id) {
      throw new OperationOutcomeError(badRequest('Missing id'));
    }

    if (options?.ifMatch) {
      const versionId = options.ifMatch;
      const existing = this.resources.get(resource.resourceType)?.get(resource.id);
      if (!existing) {
        throw new OperationOutcomeError(notFound);
      }

      if (existing.meta?.versionId !== versionId) {
        throw new OperationOutcomeError(preconditionFailed);
      }
    }

    const result = deepClone(resource);
    if (result.meta) {
      if (result.meta.versionId) {
        delete result.meta.versionId;
      }
      if (result.meta.lastUpdated) {
        delete result.meta.lastUpdated;
      }
    }
    return this.createResource(result);
  }

  async patchResource(resourceType, id, patch) {
    const resource = await this.readResource(resourceType, id);

    try {
      const patchResult = applyPatch(resource, patch).filter(Boolean);
      if (patchResult.length > 0) {
        throw new OperationOutcomeError(badRequest(patchResult.map((e) => e.message).join('\n')));
      }
    } catch (err) {
      throw new OperationOutcomeError(normalizeOperationOutcome(err));
    }

    return this.updateResource(resource);
  }

  async readResource(resourceType, id) {
    const resource = this.resources.get(resourceType)?.get(id);
    if (!resource) {
      throw new OperationOutcomeError(notFound);
    }
    return deepClone(resource);
  }

  async readReference(reference) {
    const parts = reference.reference?.split('/');
    if (!parts || parts.length !== 2) {
      throw new OperationOutcomeError(badRequest('Invalid reference'));
    }
    return this.readResource(parts[0], parts[1]);
  }

  async readReferences(references) {
    return Promise.all(references.map((r) => this.readReference(r)));
  }

  async readHistory(resourceType, id) {
    await this.readResource(resourceType, id);
    const entry = (this.history.get(resourceType)?.get(id) ?? [])
      .slice() // shallow copy to avoid mutating stored history
      .reverse()
      .map((version) => ({ resource: deepClone(version) }));
    return {
      resourceType: 'Bundle',
      type: 'history',
      ...(entry.length ? { entry } : undefined),
    };
  }

  async readVersion(resourceType, id, versionId) {
    await this.readResource(resourceType, id);
    const version = this.history.get(resourceType)?.get(id)?.find((v) => v.meta?.versionId === versionId);
    if (!version) {
      throw new OperationOutcomeError(notFound);
    }
    return deepClone(version);
  }

  async search(searchRequest) {
    const { resourceType } = searchRequest;
    const resources = this.resources.get(resourceType) ?? new Map();
    const result = [];
    for (const resource of resources.values()) {
      if (matchesSearchRequest(resource, searchRequest)) {
        result.push(resource);
      }
    }
    let entry = result.map((resource) => ({ resource: deepClone(resource) }));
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
    return {
      resourceType: 'Bundle',
      type: 'searchset',
      entry: entry.length ? entry : undefined,
      total: result.length,
    };
  }

  async searchByReference(searchRequest, referenceField, references) {
    searchRequest.filters ??= [];
    const results = {};
    for (const reference of references) {
      searchRequest.filters.push({ code: referenceField, operator: Operator.EQUALS, value: reference });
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

  async deleteResource(resourceType, id) {
    if (!this.resources.get(resourceType)?.get(id)) {
      throw new OperationOutcomeError(notFound);
    }
    this.resources.get(resourceType)?.delete(id);
  }

  withTransaction(callback) {
    // MemoryRepository currently does not support transactions
    console.debug('WARN: MemoryRepository does not support transactions');
    return callback(undefined);
  }
}

export function sortComparator(a, b, sortRule) {
  const searchParam = globalSchema.types[a.resourceType]?.searchParams?.[sortRule.code];
  const expression = searchParam?.expression;
  if (!expression) {
    return 0;
  }
  const aStr = JSON.stringify(evalFhirPath(expression, a));
  const bStr = JSON.stringify(evalFhirPath(expression, b));
  return aStr.localeCompare(bStr) * (sortRule.descending ? -1 : 1);
}
