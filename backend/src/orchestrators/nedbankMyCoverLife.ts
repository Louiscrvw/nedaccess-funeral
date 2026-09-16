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

      if (action === 'validateCoverOverMax') {
        const data = await (await import('../services/validation')).collectCurrentAnswers(context.applicationId);
        const sel = (await import('../services/lifeCoverRules')).extractLifeCoverSelections(data);
        const { validateCoverOverMax } = await import('../services/lifeCoverRules');
        const proposedFuneral =
          (sel.funeralRider ? sel.funeralRiderCover : 0) ||
          (sel.funeralMain ? sel.funeralMainCover : 0) ||
          (sel.funeralFamily ? sel.funeralFamilyCover : 0);
        const failures = validateCoverOverMax({
          proposedLifeCover: sel.deathCover,
          proposedFuneralCover: proposedFuneral,
          existingLifeCover: Number(params.existingLifeCover) || 0,
          existingFuneralCover: Number(params.existingFuneralCover) || 0,
        });
        if (failures.length) {
          return this.error(failures.map((f) => ({ field: f.path, message: f.message })), { failures });
        }
        return this.success({ valid: true });
      }

      return this.error([{ message: `Unknown action: ${action}` }]);
    } catch (error) {
      console.error(`MyCover Life orchestrator error [${action}]:`, error);
      return this.error([{ message: (error as Error).message || 'Life cover orchestration failed' }]);
    }
  }
}
