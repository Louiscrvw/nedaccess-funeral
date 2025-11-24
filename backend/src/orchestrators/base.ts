import { AppDataSource } from '../config/typeorm.ops';

/**
 * Context passed to orchestrator action methods
 */
export interface OrchestratorContext {
  applicationId: number;
  userId: string;
  isAgentApplication: boolean;
  formData: Record<string, any>;      // Current form answers
  apiMetadata: Record<string, any>;   // Existing API state
}

/**
 * Response from orchestrator action methods
 */
export interface OrchestratorResponse {
  success: boolean;
  data?: any;                          // Data to return to frontend
  metadata?: Record<string, any>;      // Updates to merge into api_metadata
  errors?: Array<{ field?: string; message: string }>;
  warnings?: string[];
}

/**
 * Base abstract class for all product-specific orchestrators
 * 
 * Orchestrators handle complex API flows for products that require
 * external API integration throughout the application journey.
 */
export abstract class BaseOrchestrator {
  /** 
   * Product key this orchestrator handles 
   * Must match the productKey in form definition
   */
  abstract productKey: string;

  /**
   * Execute an action for this orchestrator
   * 
   * @param action - Action name (e.g., "loadAccounts", "generateQuote")
   * @param context - Current application context
   * @param params - Action-specific parameters from frontend
   * @returns Response with data, metadata updates, and errors
   */
  abstract executeAction(
    action: string,
    context: OrchestratorContext,
    params: Record<string, any>
  ): Promise<OrchestratorResponse>;

  /**
   * Helper method to save/merge metadata updates to database
   * 
   * @param applicationId - Application ID
   * @param isAgentApplication - Whether this is an agent application
   * @param updates - Metadata updates to merge
   */
  protected async saveMetadata(
    applicationId: number,
    isAgentApplication: boolean,
    updates: Record<string, any>
  ): Promise<void> {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    const tableName = isAgentApplication ? 'agent_applications' : 'applications';

    // Load existing metadata
    const rows = await AppDataSource.query(
      `SELECT api_metadata FROM ${tableName} WHERE id = @0`,
      [applicationId]
    );

    if (rows.length === 0) {
      throw new Error(`Application ${applicationId} not found`);
    }

    const existing = rows[0].api_metadata ? JSON.parse(rows[0].api_metadata) : {};
    const merged = { ...existing, ...updates };

    // Save merged metadata
    await AppDataSource.query(
      `UPDATE ${tableName} SET api_metadata = @0 WHERE id = @1`,
      [JSON.stringify(merged), applicationId]
    );
  }

  /**
   * Helper method to load current metadata from database
   * 
   * @param applicationId - Application ID
   * @param isAgentApplication - Whether this is an agent application
   * @returns Current metadata object (empty object if none exists)
   */
  protected async loadMetadata(
    applicationId: number,
    isAgentApplication: boolean
  ): Promise<Record<string, any>> {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    const tableName = isAgentApplication ? 'agent_applications' : 'applications';

    const rows = await AppDataSource.query(
      `SELECT api_metadata FROM ${tableName} WHERE id = @0`,
      [applicationId]
    );

    if (rows.length === 0) {
      throw new Error(`Application ${applicationId} not found`);
    }

    return rows[0].api_metadata ? JSON.parse(rows[0].api_metadata) : {};
  }

  /**
   * Create a success response
   */
  protected success(data?: any, metadata?: Record<string, any>): OrchestratorResponse {
    return {
      success: true,
      data,
      ...(metadata && { metadata }),
    };
  }

  /**
   * Create an error response
   */
  protected error(errors: Array<{ field?: string; message: string }>, data?: any): OrchestratorResponse {
    return {
      success: false,
      data,
      errors,
    };
  }

  /**
   * Create a success response with warnings
   */
  protected warning(data: any, warnings: string[], metadata?: Record<string, any>): OrchestratorResponse {
    return {
      success: true,
      data,
      ...(metadata && { metadata }),
      warnings,
    };
  }
}

