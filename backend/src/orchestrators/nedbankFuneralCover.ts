/**
 * Nedbank Funeral Cover Orchestrator
 * 
 * Handles API orchestration for Nedbank Funeral Cover product (funeral_cover_tcs)
 * Implements the multi-step flow:
 * 1. Load accounts
 * 2. Get max dependants
 * 3. Get dependant categories
 * 4. Get cover ranges
 * 5. Validate cover amounts
 * 6. Prefill demographics
 * 7. Generate quote
 * 8. Accept quote
 * 9. Issue policy
 */

import { BaseOrchestrator, OrchestratorContext, OrchestratorResponse } from './base';
import { nedbankApi } from '../integrations/nedbank';
import type {
  LifeInsuranceQuoteRequest,
  IssuePolicyRequest,
} from '../integrations/nedbank/types';

export class NedbankFuneralCoverOrchestrator extends BaseOrchestrator {
  productKey = 'funeral_cover_tcs';

  async executeAction(
    action: string,
    context: OrchestratorContext,
    params: Record<string, any>
  ): Promise<OrchestratorResponse> {
    // Check if Nedbank API is enabled
    if (!nedbankApi.isEnabled()) {
      return this.warning(
        { mock: true, message: 'Nedbank API is disabled, returning mock data' },
        ['Nedbank API is disabled. Enable NEDBANK_API_ENABLED for live data.'],
        { mockMode: true }
      );
    }

    try {
      switch (action) {
        case 'loadAccounts':
          return await this.loadAccounts(context);
        case 'getMaxDependants':
          return await this.getMaxDependants(context, params);
        case 'getDependantCategories':
          return await this.getDependantCategories(context, params);
        case 'getCoverRanges':
          return await this.getCoverRanges(context, params);
        case 'validateCoverAmount':
          return await this.validateCoverAmount(context, params);
        case 'prefillDemographics':
          return await this.prefillDemographics(context, params);
        case 'generateQuote':
          return await this.generateQuote(context);
        case 'acceptQuote':
          return await this.acceptQuote(context, params);
        case 'issuePolicy':
          return await this.issuePolicy(context);
        default:
          throw new Error(`Unknown action: ${action}`);
      }
    } catch (error: any) {
      console.error(`Nedbank Funeral Cover orchestrator error [${action}]:`, error);
      return this.error([{
        message: error.message || 'An error occurred during orchestration',
      }], { error: error.message });
    }
  }

  /**
   * Load user's Nedbank accounts (for debit order setup)
   */
  private async loadAccounts(context: OrchestratorContext): Promise<OrchestratorResponse> {
    const response = await nedbankApi.getAccounts({
      includeQuotes: true,
      includeApplications: true,
    });

    return this.success(
      { accounts: response.accounts },
      { 
        accounts: response.accounts,
        accountsLoadedAt: new Date().toISOString(),
      }
    );
  }

  /**
   * Get maximum number of dependants allowed based on main member coverage
   */
  private async getMaxDependants(
    context: OrchestratorContext,
    params: { isMainMemberCovered?: boolean }
  ): Promise<OrchestratorResponse> {
    const isMainMemberCovered = params.isMainMemberCovered ?? true;

    const response = await nedbankApi.getMaximumDependents({
      ismmcovered: isMainMemberCovered,
    });

    return this.success(
      { maxDependants: response.maxDependants },
      {
        maxDependants: response.maxDependants,
        isMainMemberCovered,
      }
    );
  }

  /**
   * Get allowed dependant categories for a specific dependant
   */
  private async getDependantCategories(
    context: OrchestratorContext,
    params: { age?: number; gender?: 'Male' | 'Female'; isMainMemberCovered?: boolean }
  ): Promise<OrchestratorResponse> {
    const response = await nedbankApi.getDependentLists({
      ...(params.age !== undefined && { dependentage: params.age }),
      ...(params.gender && { gender: params.gender }),
      productid: 1390, // Funeral cover product ID
      ismmcovered: params.isMainMemberCovered ?? true,
      channelid: 'ob', // Online banking channel
    });

    return this.success({ categories: response.categories });
  }

  /**
   * Get cover amount ranges (min/max) for the selected plan
   */
  private async getCoverRanges(
    context: OrchestratorContext,
    params: { includeMainMember?: boolean; dependants?: any[] }
  ): Promise<OrchestratorResponse> {
    const response = await nedbankApi.getCoverAmountRanges({
      productId: 1390,
      includeMainMember: params.includeMainMember ?? true,
      dependants: params.dependants || [],
    });

    return this.success(
      {
        minCover: response.minCover,
        maxCover: response.maxCover,
        step: response.step || 1000,
      },
      { coverRanges: response }
    );
  }

  /**
   * Validate a specific cover amount against existing/allowed cover
   */
  private async validateCoverAmount(
    context: OrchestratorContext,
    params: Record<string, any>
  ): Promise<OrchestratorResponse> {
    const response = await nedbankApi.getCoverAmountDetails({
      productId: 1390,
      lives: params.lives || [],
    });

    if (!response.valid) {
      return this.error(
        response.errors?.map(e => ({ field: e.life, message: e.message })) || [{
          message: 'Cover amount validation failed'
        }],
        response
      );
    }

    return this.success(response);
  }

  /**
   * Prefill demographics from ID/Passport number
   */
  private async prefillDemographics(
    context: OrchestratorContext,
    params: { idNumber?: string; passportNumber?: string }
  ): Promise<OrchestratorResponse> {
    const response = await nedbankApi.getDemographicsEnquiry({
      ...(params.idNumber && { idNumber: params.idNumber }),
      ...(params.passportNumber && { passportNumber: params.passportNumber }),
    });

    return this.success({
      demographics: response.parsed || {},
    });
  }

  /**
   * Generate a funeral cover quote
   */
  private async generateQuote(context: OrchestratorContext): Promise<OrchestratorResponse> {
    // Extract quote data from form data
    const coverPlan = context.formData['setup_plan.cover_plan'];
    const selfCoverAmount = Number(context.formData['setup_plan.self_cover_amount'] || 0);
    
    // Build lives array for quote request
    const lives: LifeInsuranceQuoteRequest['lives'] = [];

    // Add main member if covered
    if (coverPlan === 'myself' || coverPlan === 'myself_and_dependants') {
      lives.push({
        role: 'MainMember',
        idNumber: context.formData['contact_confirm.id_number'], // Adjust based on actual form structure
        cover: selfCoverAmount,
      });
    }

    // Add dependants if any
    if (coverPlan === 'myself_and_dependants' || coverPlan === 'dependants_only') {
      // Parse dependants from form data (assuming repeater structure)
      const dependants = this.extractDependantsFromFormData(context.formData);
      for (const dep of dependants) {
        lives.push({
          role: 'Dependant',
          ...(dep.idNumber && { idNumber: dep.idNumber }),
          ...(dep.category && { category: dep.category }),
          ...(dep.relationship && { relationship: dep.relationship }),
          cover: dep.coverAmount,
        });
      }
    }

    if (lives.length === 0) {
      return this.error([{ message: 'No lives selected for cover' }]);
    }

    // Generate quote
    const response = await nedbankApi.createQuote({
      productId: 1390,
      channelId: 'ob',
      includeMainMember: coverPlan !== 'dependants_only',
      lives,
      pricingOptions: {
        nedbankAccount: true,
        otherBank: true,
      },
    });

    return this.success(
      {
        quoteId: response.quoteId,
        premiums: response.premiums,
        items: response.items,
        validUntil: response.validUntil,
      },
      {
        quoteId: response.quoteId,
        quotePremiums: response.premiums,
        quoteItems: response.items,
        quoteValidUntil: response.validUntil,
        quoteGeneratedAt: new Date().toISOString(),
      }
    );
  }

  /**
   * Accept the generated quote
   */
  private async acceptQuote(
    context: OrchestratorContext,
    params: { selectedOption?: 'nedbankAccount' | 'otherBank' }
  ): Promise<OrchestratorResponse> {
    const quoteId = context.apiMetadata.quoteId;
    
    if (!quoteId) {
      return this.error([{ message: 'No quote ID found. Generate a quote first.' }]);
    }

    const selectedOption = params.selectedOption || 
      (context.formData['setup_plan.premium_choice'] === 'nedbank_debit_order' 
        ? 'nedbankAccount' 
        : 'otherBank');

    const response = await nedbankApi.updateQuote({
      quoteId,
      status: 'Accepted',
      selectedOption,
    });

    return this.success(
      {
        quoteId: response.quoteId,
        status: response.status,
        acceptedAt: response.acceptedAt,
      },
      {
        quoteAccepted: true,
        quoteAcceptedAt: response.acceptedAt,
        selectedPremiumOption: selectedOption,
      }
    );
  }

  /**
   * Issue the final policy (submission step)
   */
  private async issuePolicy(context: OrchestratorContext): Promise<OrchestratorResponse> {
    const quoteId = context.apiMetadata.quoteId;
    
    if (!quoteId) {
      return this.error([{ message: 'No quote ID found. Generate and accept a quote first.' }]);
    }

    if (!context.apiMetadata.quoteAccepted) {
      return this.error([{ message: 'Quote must be accepted before issuing policy.' }]);
    }

    // Extract debit order details from form data
    const debitAccountId = context.formData['payment.debit_account'];
    const paymentDate = context.formData['payment.payment_date'];

    if (!debitAccountId || !paymentDate) {
      return this.error([{ 
        message: 'Debit order details are required to issue policy.' 
      }]);
    }

    // Extract beneficiary details
    const beneficiaryIdNumber = context.formData['beneficiary.beneficiary_id_number'];

    const request: IssuePolicyRequest = {
      quoteId,
      debitOrder: {
        accountId: debitAccountId,
        paymentDate,
      },
      ...(beneficiaryIdNumber && {
        beneficiary: {
          idNumber: beneficiaryIdNumber,
        },
      }),
    };

    const response = await nedbankApi.issuePolicy(request);

    if (response.status === 'Failed') {
      return this.error([{
        message: response.message || 'Policy issuance failed',
      }], response);
    }

    return this.success(
      {
        policyId: response.policyId,
        policyNumber: response.policyNumber,
        status: response.status,
        issuedAt: response.issuedAt,
        message: response.message,
      },
      {
        policyId: response.policyId,
        policyNumber: response.policyNumber,
        policyStatus: response.status,
        policyIssuedAt: response.issuedAt || new Date().toISOString(),
      }
    );
  }

  /**
   * Helper: Extract dependants from form data
   * Handles repeater field structure: setup_plan.dependants[0].field_name
   */
  private extractDependantsFromFormData(formData: Record<string, any>): Array<{
    dependantId: string;
    idNumber?: string;
    title?: string;
    initials?: string;
    firstName?: string;
    surname?: string;
    category: string;
    relationship: string;
    coverAmount: number;
  }> {
    const dependants: any[] = [];
    const dependantKeys = Object.keys(formData).filter(k => k.startsWith('setup_plan.dependants['));

    // Group by index
    const indices = new Set<number>();
    dependantKeys.forEach(key => {
      const match = key.match(/dependants\[(\d+)\]/);
      if (match) {
        indices.add(Number(match[1]));
      }
    });

    // Extract each dependant
    indices.forEach(index => {
      const prefix = `setup_plan.dependants[${index}]`;
      dependants.push({
        dependantId: formData[`${prefix}.dependant_id`] || `DEPENDENT${index + 1}`,
        idNumber: formData[`${prefix}.id_number`],
        title: formData[`${prefix}.title`],
        initials: formData[`${prefix}.initials`],
        firstName: formData[`${prefix}.first_name`],
        surname: formData[`${prefix}.surname`],
        category: formData[`${prefix}.category`],
        relationship: formData[`${prefix}.relationship_to_you`],
        coverAmount: Number(formData[`${prefix}.cover_amount`] || 0),
      });
    });

    return dependants;
  }
}

