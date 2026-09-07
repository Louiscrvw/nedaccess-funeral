import { BaseOrchestrator, type OrchestratorContext, type OrchestratorResponse } from './base';
import { lifeInsuranceService } from '../services/lifeInsuranceService';

export class NedbankMyCoverLifeOrchestrator extends BaseOrchestrator {
  productKey = 'life_cover';

  async executeAction(
    action: string,
    context: OrchestratorContext,
    params: Record<string, any>,
  ): Promise<OrchestratorResponse> {
    try {
      if (action === 'generateQuote') {
        const quoted = await lifeInsuranceService.generateQuoteForApplication(
          context.applicationId,
          params.productCode || 'LIFE',
          'agent',
        );
        if (quoted.resultCode !== 'R00') {
          return this.error([{ message: quoted.resultDescription || 'Quote failed' }], quoted);
        }
        return this.success(quoted, {
          trackingID: quoted.trackingId,
          netPremium: quoted.netPremium,
          quotedAt: new Date().toISOString(),
        });
      }

      if (action === 'issuePolicy') {
        const issued = await lifeInsuranceService.issuePolicyForApplication(
          context.applicationId,
          params.productCode || 'LIFE',
        );
        if (issued.resultCode && issued.resultCode !== 'R00') {
          return this.error([{ message: issued.resultDescription || 'Issue failed' }], issued);
        }
        return this.success(issued, {
          policyNumber: issued.policyNumber,
          policyStatus: issued.status,
          issuedAt: issued.issuedAt,
        });
      }

      return this.error([{ message: `Unknown action: ${action}` }]);
    } catch (error) {
      console.error(`MyCover Life orchestrator error [${action}]:`, error);
      return this.error([{ message: (error as Error).message || 'Life cover orchestration failed' }]);
    }
  }
}
