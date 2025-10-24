import {Datastore} from "./db.js";

const rootResourcePaths = [
  'this_user',
  ''
]
export class Resoruce {}
export class ResourceProperty {}
export class ResoorceRel {}
export class ResourcePath {
  constructor(path = '', origin = null) {
    this.origin = origin; // A resource or resource ID or null for absolute
    this.paths = path.split(':');
  }
}

export class ResourceRepository {
  constructor() {
    this.odb = new Datastore('Resource');
    this.pdb = new Datastore('ResourceProperty');
    this.rdb = new Datastore('ResourceRel');
    this.tdb = new Datastore('ResourceType', {
      primaryKey: 'typeName',
      sortKey: 'specType',
    });
  }

  async getResourceType(typeName) {

  }

  async allResources() {
    return await this.odb.every();
  }
  async allProperties() {
    return await this.pdb.every();
  }
  async allRelationships() {
    return await this.rdb.every();
  }
  async allResourceTypes() {
    return await this.tdb.every();
  }


}

class ResourceCache {

}
