import {Datastore} from "./db.js";
import {DatastoreException, InvalidOperationException, NoSuchEntityException, ConflictException} from "./dbexception.js";
import {v4 as uuidv4} from 'uuid';

export class IntegrationDatastore {
  constructor() {
    this.organizations = new Datastore("Organization");
    this.applications = new Datastore("Application");
    this.services = new Datastore("Service");
    this.integrations = new Datastore("Integration");
  }

  // Validation helpers
  validateRequired(data, fields, entityType) {
    const missing = fields.filter(field => !data[field]);
    if (missing.length > 0) {
      throw new InvalidOperationException(`Missing required fields for ${entityType}: ${missing.join(', ')}`);
    }
  }

  addTimestamps(data, isUpdate = false) {
    const now = new Date().toISOString();
    if (!isUpdate) {
      data.createdAt = now;
    }
    data.updatedAt = now;
    return data;
  }

  ///////////////////////////////////////////////
  // Organization Management API
  ///////////////////////////////////////////////

  async getOrganizations() {
    const result = await this.organizations.every();
    return result.items;
  }

  async getOrganization(organizationId) {
    return await this.organizations.get(organizationId);
  }

  async createOrganization(organizationData) {
    console.debug("Creating organization:", organizationData);
    
    // Validate required fields
    this.validateRequired(organizationData, ['name', 'contactEmail'], 'Organization');
    
    // Check for existing organization by name
    const existing = await this.organizations.find("name", "=", organizationData.name);
    if (existing && existing.length > 0) {
      throw new ConflictException(`Organization with name ${organizationData.name} already exists`);
    }

    const orgData = {
      id: uuidv4(),
      ...organizationData,
      status: organizationData.status || 'active'
    };

    return await this.organizations.create(this.addTimestamps(orgData));
  }

  async updateOrganization(organizationId, updateData) {
    const existing = await this.getOrganization(organizationId);
    if (!existing) {
      throw new NoSuchEntityException(`Organization with id ${organizationId} not found`);
    }

    // If updating name, check for conflicts
    if (updateData.name && updateData.name !== existing.name) {
      const nameConflict = await this.organizations.find("name", "=", updateData.name);
      if (nameConflict && nameConflict.length > 0) {
        throw new ConflictException(`Organization with name ${updateData.name} already exists`);
      }
    }

    return await this.organizations.update(organizationId, this.addTimestamps(updateData, true));
  }

  async deleteOrganization(organizationId) {
    // Check if organization has applications
    const applications = await this.applications.find("organizationId", "=", organizationId);
    if (applications && applications.length > 0) {
      throw new InvalidOperationException("Cannot delete organization with existing applications");
    }

    return await this.organizations.delete(organizationId);
  }

  ///////////////////////////////////////////////
  // Application Management API
  ///////////////////////////////////////////////

  async getApplications() {
    const result = await this.applications.every();
    return result.items;
  }

  async getApplication(applicationId) {
    return await this.applications.get(applicationId);
  }

  async createApplication(applicationData) {
    console.debug("Creating application:", applicationData);
    
    // Validate required fields
    this.validateRequired(applicationData, ['organizationId', 'name', 'type'], 'Application');
    
    // Verify organization exists
    await this.getOrganization(applicationData.organizationId);

    // Check for existing application by name within organization
    const existing = await this.applications.find("name", "=", applicationData.name);
    const orgConflict = existing && existing.find(app => app.organizationId === applicationData.organizationId);
    if (orgConflict) {
      throw new ConflictException(`Application with name ${applicationData.name} already exists in this organization`);
    }

    const appData = {
      id: uuidv4(),
      ...applicationData,
      status: applicationData.status || 'active'
    };

    return await this.applications.create(this.addTimestamps(appData));
  }

  async updateApplication(applicationId, updateData) {
    const existing = await this.getApplication(applicationId);
    if (!existing) {
      throw new NoSuchEntityException(`Application with id ${applicationId} not found`);
    }

    // If updating organization, verify it exists
    if (updateData.organizationId && updateData.organizationId !== existing.organizationId) {
      await this.getOrganization(updateData.organizationId);
    }

    // If updating name, check for conflicts within the same organization
    if (updateData.name && updateData.name !== existing.name) {
      const orgId = updateData.organizationId || existing.organizationId;
      const nameConflicts = await this.applications.find("name", "=", updateData.name);
      const orgConflict = nameConflicts && nameConflicts.find(app => app.organizationId === orgId);
      if (orgConflict) {
        throw new ConflictException(`Application with name ${updateData.name} already exists in this organization`);
      }
    }

    return await this.applications.update(applicationId, this.addTimestamps(updateData, true));
  }

  async deleteApplication(applicationId) {
    // Check if application has integrations
    const integrations = await this.integrations.find("applicationId", "=", applicationId);
    if (integrations && integrations.length > 0) {
      throw new InvalidOperationException("Cannot delete application with existing integrations");
    }

    return await this.applications.delete(applicationId);
  }

  ///////////////////////////////////////////////
  // Service Management API
  ///////////////////////////////////////////////

  async getServices() {
    const result = await this.services.every();
    return result.items;
  }

  async getService(serviceId) {
    return await this.services.get(serviceId);
  }

  async createService(serviceData) {
    console.debug("Creating service:", serviceData);
    
    // Validate required fields
    this.validateRequired(serviceData, ['name', 'type', 'baseUrl', 'version'], 'Service');
    
    // Check for existing service by name
    const existing = await this.services.find("name", "=", serviceData.name);
    if (existing && existing.length > 0) {
      throw new ConflictException(`Service with name ${serviceData.name} already exists`);
    }

    const svcData = {
      id: uuidv4(),
      ...serviceData,
      status: serviceData.status || 'active'
    };

    return await this.services.create(this.addTimestamps(svcData));
  }

  async updateService(serviceId, updateData) {
    const existing = await this.getService(serviceId);
    if (!existing) {
      throw new NoSuchEntityException(`Service with id ${serviceId} not found`);
    }

    // If updating name, check for conflicts
    if (updateData.name && updateData.name !== existing.name) {
      const nameConflict = await this.services.find("name", "=", updateData.name);
      if (nameConflict && nameConflict.length > 0) {
        throw new ConflictException(`Service with name ${updateData.name} already exists`);
      }
    }

    return await this.services.update(serviceId, this.addTimestamps(updateData, true));
  }

  async deleteService(serviceId) {
    // Check if service has integrations
    const integrations = await this.integrations.find("serviceId", "=", serviceId);
    if (integrations && integrations.length > 0) {
      throw new InvalidOperationException("Cannot delete service with existing integrations");
    }

    return await this.services.delete(serviceId);
  }

  ///////////////////////////////////////////////
  // Integration Management API
  ///////////////////////////////////////////////

  async getIntegrations() {
    const result = await this.integrations.every();
    return result.items;
  }

  async getIntegration(integrationId) {
    return await this.integrations.get(integrationId);
  }

  async createIntegration(integrationData) {
    console.debug("Creating integration:", integrationData);
    
    // Validate required fields
    this.validateRequired(integrationData, ['organizationId', 'applicationId', 'serviceId', 'name', 'type'], 'Integration');
    
    // Verify related entities exist
    await this.getOrganization(integrationData.organizationId);
    await this.getApplication(integrationData.applicationId);
    await this.getService(integrationData.serviceId);

    // Check for existing integration by name within organization
    const existing = await this.integrations.find("name", "=", integrationData.name);
    const orgConflict = existing && existing.find(int => int.organizationId === integrationData.organizationId);
    if (orgConflict) {
      throw new ConflictException(`Integration with name ${integrationData.name} already exists in this organization`);
    }

    const intData = {
      id: uuidv4(),
      ...integrationData,
      status: integrationData.status || 'pending',
      configuration: integrationData.configuration || {}
    };

    return await this.integrations.create(this.addTimestamps(intData));
  }

  async updateIntegration(integrationId, updateData) {
    const existing = await this.getIntegration(integrationId);
    if (!existing) {
      throw new NoSuchEntityException(`Integration with id ${integrationId} not found`);
    }

    // Verify related entities exist if they're being updated
    if (updateData.organizationId && updateData.organizationId !== existing.organizationId) {
      await this.getOrganization(updateData.organizationId);
    }
    if (updateData.applicationId && updateData.applicationId !== existing.applicationId) {
      await this.getApplication(updateData.applicationId);
    }
    if (updateData.serviceId && updateData.serviceId !== existing.serviceId) {
      await this.getService(updateData.serviceId);
    }

    // If updating name, check for conflicts within the same organization
    if (updateData.name && updateData.name !== existing.name) {
      const orgId = updateData.organizationId || existing.organizationId;
      const nameConflicts = await this.integrations.find("name", "=", updateData.name);
      const orgConflict = nameConflicts && nameConflicts.find(int => int.organizationId === orgId);
      if (orgConflict) {
        throw new ConflictException(`Integration with name ${updateData.name} already exists in this organization`);
      }
    }

    // Handle lastSync timestamp for active integrations
    if (updateData.status === 'active' && existing.status !== 'active') {
      updateData.lastSync = new Date().toISOString();
    }

    return await this.integrations.update(integrationId, this.addTimestamps(updateData, true));
  }

  async deleteIntegration(integrationId) {
    return await this.integrations.delete(integrationId);
  }

  ///////////////////////////////////////////////
  // Dashboard Statistics API
  ///////////////////////////////////////////////

  async getDashboardStats() {
    try {
      const [orgs, apps, services, integrations] = await Promise.all([
        this.getOrganizations(),
        this.getApplications(),
        this.getServices(),
        this.getIntegrations()
      ]);

      const activeIntegrations = integrations.filter(int => int.status === 'active').length;
      const errorIntegrations = integrations.filter(int => int.status === 'error').length;

      return {
        totalOrganizations: orgs.length,
        totalApplications: apps.length,
        totalServices: services.length,
        totalIntegrations: integrations.length,
        activeIntegrations,
        errorIntegrations
      };
    } catch (error) {
      console.error("Error fetching dashboard stats:", error);
      throw new DatastoreException("Failed to fetch dashboard statistics");
    }
  }
}