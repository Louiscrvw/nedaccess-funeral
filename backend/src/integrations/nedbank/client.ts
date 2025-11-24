/**
 * Nedbank API Client
 * 
 * Typed HTTP client for Nedbank Insurance APIs
 */

import axios, { AxiosInstance, AxiosError } from 'axios';
import { env } from '../../config/env';
import type {
  GetAccountsResponse,
  GetMaxDependentsRequest,
  GetMaxDependentsResponse,
  GetDependentListsRequest,
  GetDependentListsResponse,
  DemographicsEnquiryRequest,
  DemographicsEnquiryResponse,
  CoverAmountRangesRequest,
  CoverAmountRangesResponse,
  CoverAmountDetailsRequest,
  CoverAmountDetailsResponse,
  LifeInsuranceQuoteRequest,
  LifeInsuranceQuoteResponse,
  UpdateQuoteRequest,
  UpdateQuoteResponse,
  IssuePolicyRequest,
  IssuePolicyResponse,
  NedbankApiError,
} from './types';

export class NedbankApiClient {
  private client: AxiosInstance;
  private enabled: boolean;

  constructor() {
    this.enabled = env.NEDBANK_API_ENABLED;
    
    if (!this.enabled) {
      console.warn('⚠️  Nedbank API is disabled (NEDBANK_API_ENABLED=false)');
    }

    this.client = axios.create({
      baseURL: env.NEDBANK_API_BASE_URL || 'https://api.nedbank.com.na',
      timeout: env.NEDBANK_API_TIMEOUT_MS,
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        ...(env.NEDBANK_API_KEY && { 'Authorization': `Bearer ${env.NEDBANK_API_KEY}` }),
      },
    });

    // Add response interceptor for error handling
    this.client.interceptors.response.use(
      (response) => response,
      (error: AxiosError<NedbankApiError>) => {
        const apiError: NedbankApiError = {
          error: error.response?.data?.error || 'nedbank_api_error',
          message: error.response?.data?.message || error.message || 'Unknown Nedbank API error',
          details: error.response?.data?.details,
        };
        if (error.response?.status?.toString()) {
          apiError.code = error.response.status.toString();
        }
        console.error('Nedbank API Error:', apiError);
        throw apiError;
      }
    );
  }

  /**
   * Check if Nedbank API is enabled
   */
  isEnabled(): boolean {
    return this.enabled;
  }

  /**
   * Get existing accounts, quotes, and applications
   * GET /nedbank/wealthmanagement/insurancepolicies/v3/accounts
   */
  async getAccounts(params?: { includeQuotes?: boolean; includeApplications?: boolean }): Promise<GetAccountsResponse> {
    this.checkEnabled();
    
    const response = await this.client.get<GetAccountsResponse>(
      '/nedbank/wealthmanagement/insurancepolicies/v3/accounts',
      { params: {
        includeQuotes: params?.includeQuotes ? 'Yes' : 'No',
        includeApplications: params?.includeApplications ? 'Yes' : 'No',
      }}
    );
    
    return response.data;
  }

  /**
   * Get maximum number of dependents allowed
   * GET /referencedata/v1/insurance/products/maximumdependents
   */
  async getMaximumDependents(request: GetMaxDependentsRequest): Promise<GetMaxDependentsResponse> {
    this.checkEnabled();
    
    const response = await this.client.get<GetMaxDependentsResponse>(
      '/referencedata/v1/insurance/products/maximumdependents',
      { params: { ismmcovered: request.ismmcovered } }
    );
    
    return response.data;
  }

  /**
   * Get allowed dependent categories based on criteria
   * GET /referencedata/v1/insurance/products/dependentlists
   */
  async getDependentLists(request: GetDependentListsRequest): Promise<GetDependentListsResponse> {
    this.checkEnabled();
    
    const response = await this.client.get<GetDependentListsResponse>(
      '/referencedata/v1/insurance/products/dependentlists',
      { params: request }
    );
    
    return response.data;
  }

  /**
   * Get client demographics from ID/Passport (DHA/Flex lookup)
   * POST /wealthproducts/insuranceclientsdetailsenquiries/v1/clients/demographics/enquiries
   */
  async getDemographicsEnquiry(request: DemographicsEnquiryRequest): Promise<DemographicsEnquiryResponse> {
    this.checkEnabled();
    
    const response = await this.client.post<DemographicsEnquiryResponse>(
      '/wealthproducts/insuranceclientsdetailsenquiries/v1/clients/demographics/enquiries',
      request
    );
    
    return response.data;
  }

  /**
   * Get cover amount ranges (min/max) for the product
   * POST /insuranceproducts/v1/products/1390/coveramountranges
   */
  async getCoverAmountRanges(request: CoverAmountRangesRequest): Promise<CoverAmountRangesResponse> {
    this.checkEnabled();
    
    const response = await this.client.post<CoverAmountRangesResponse>(
      `/insuranceproducts/v1/products/${request.productId}/coveramountranges`,
      request
    );
    
    return response.data;
  }

  /**
   * Validate cover amounts against existing/allowed cover
   * POST /insuranceproducts/v1/products/1390/coveramountdetails
   */
  async getCoverAmountDetails(request: CoverAmountDetailsRequest): Promise<CoverAmountDetailsResponse> {
    this.checkEnabled();
    
    const response = await this.client.post<CoverAmountDetailsResponse>(
      `/insuranceproducts/v1/products/${request.productId}/coveramountdetails`,
      request
    );
    
    return response.data;
  }

  /**
   * Generate a life insurance quote
   * POST /lifeinsurancequote/v1/quotes
   */
  async createQuote(request: LifeInsuranceQuoteRequest): Promise<LifeInsuranceQuoteResponse> {
    this.checkEnabled();
    
    const response = await this.client.post<LifeInsuranceQuoteResponse>(
      '/lifeinsurancequote/v1/quotes',
      request
    );
    
    return response.data;
  }

  /**
   * Update quote status (accept/reject)
   * PUT /lifeinsurancequote/v1/quotes
   */
  async updateQuote(request: UpdateQuoteRequest): Promise<UpdateQuoteResponse> {
    this.checkEnabled();
    
    const response = await this.client.put<UpdateQuoteResponse>(
      '/lifeinsurancequote/v1/quotes',
      request
    );
    
    return response.data;
  }

  /**
   * Issue a policy (final step)
   * POST /lifeinsurancepolicyadministration/v2/policies
   */
  async issuePolicy(request: IssuePolicyRequest): Promise<IssuePolicyResponse> {
    this.checkEnabled();
    
    const response = await this.client.post<IssuePolicyResponse>(
      '/lifeinsurancepolicyadministration/v2/policies',
      request
    );
    
    return response.data;
  }

  /**
   * Check if API is enabled before making requests
   */
  private checkEnabled(): void {
    if (!this.enabled) {
      throw new Error('Nedbank API is disabled. Set NEDBANK_API_ENABLED=true to enable.');
    }
    if (!env.NEDBANK_API_BASE_URL) {
      throw new Error('NEDBANK_API_BASE_URL is not configured');
    }
  }
}

// Export singleton instance
export const nedbankApi = new NedbankApiClient();

