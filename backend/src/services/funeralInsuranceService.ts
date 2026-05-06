import axios, { AxiosInstance } from 'axios';
import { v4 as uuidv4 } from 'uuid';
import { getServiceConfig } from '../queries/apiConfigurations';
import { logger } from '../utils/logger';
import type {
  MaximumDependentsResponse,
  CoverAmountRangesRequest,
  CoverAmountRangesResponse,
  CoverAmountDetailsResponse,
  PolicySectionCountResponse,
  DependentListRequest,
  DependentListResponse,
  GenerateQuoteRequest,
  GenerateQuoteResponse,
  IssuePolicyRequest,
  IssuePolicyResponse,
  RejectionReasonsResponse,
  GetBanksResponse,
  EducationContentResponse,
  TrackConsentRequest,
  TrackConsentResponse,
  ClientDetailsResponse,
} from '../types/nedbank/funeral.types';

const SERVICE_KEY = 'NEDBANK_FUNERAL';
const TIMEOUT_MS = 30_000;

class FuneralInsuranceService {
  private client: AxiosInstance;
  private config: Record<string, string> = {};
  private loaded = false;

  private refDataBase = '';
  private clientRefBase = '';
  private quoteAdminBase = '';
  private issuePolicyBase = '';

  constructor() {
    this.client = axios.create({ timeout: TIMEOUT_MS });
  }

  /**
   * Load config from the api_configurations table.
   * Call at app startup and after admin config changes.
   */
  async loadConfig(
    environment: string = 'QA'
  ): Promise<void> {
    this.config = await getServiceConfig(SERVICE_KEY, environment);
    const base = this.config['BASE_URL'] || '';
    this.refDataBase = `${base}/wealthservices/insurancereferencedata/v2`;
    this.clientRefBase = `${base}/wealthservices/insuranceclientsreferencedata/v2`;
    this.quoteAdminBase = `${base}/wealthmanagement/lifeinsurancepolicyadmin/products/v4`;
    this.issuePolicyBase = `${base}/wealthmanagement/lifeinsurancequote/products/v4`;
    this.loaded = true;
    logger.info('[FuneralService] Config loaded', { environment, baseUrl: base || '(empty)' });
  }

  isLoaded(): boolean {
    return this.loaded;
  }

  getProductConfig(): {
    productCategoryId:    string;
    epcProductIdTcs:      string;
    epcProductIdFixed10k: string;
    epcProductIdFixed30k: string;
  } {
    this.ensureLoaded();
    return {
      productCategoryId:    this.config['PRODUCT_CATEGORY_ID']      || 'FUN',
      epcProductIdTcs:      this.config['EPC_PRODUCT_ID_TCS']       || '1390',
      epcProductIdFixed10k: this.config['EPC_PRODUCT_ID_FIXED_10K'] || '4232',
      epcProductIdFixed30k: this.config['EPC_PRODUCT_ID_FIXED_30K'] || '4229',
    };
  }

  private ensureLoaded(): void {
    if (!this.loaded) {
      throw new Error('FuneralInsuranceService not initialised — call loadConfig() first');
    }
  }

  private buildHeaders(): Record<string, string> {
    return {
      'accept-language': this.config['ACCEPT_LANGUAGE'] || 'en-NA',
      'x-ned-transaction-id': uuidv4(),
      'x-ned-tenant-code': this.config['TENANT_CODE'] || '',
      'x-ibm-client-id': this.config['IBM_CLIENT_ID'] || '',
      'x-ibm-client-secret': this.config['IBM_CLIENT_SECRET'] || '',
      'Content-Type': 'application/json',
    };
  }

  private defaultQueryParams(): Record<string, string> {
    return {
      channelid: this.config['CHANNEL_ID'] || '10',
      version: this.config['API_VERSION'] || '1',
    };
  }

  // ── 1. Maximum Dependents ──

  async getMaximumDependents(productId: string, isMMCovered: boolean): Promise<MaximumDependentsResponse> {
    this.ensureLoaded();
    const url = `${this.clientRefBase}/products/${productId}/maximumdependents`;
    const { data } = await this.client.get(url, {
      headers: this.buildHeaders(),
      params: { isMMCovered },
    });
    return data as MaximumDependentsResponse;
  }

  // ── 2. Cover Amount Ranges ──

  async getCoverAmountRanges(productId: string, payload: CoverAmountRangesRequest): Promise<CoverAmountRangesResponse> {
    this.ensureLoaded();
    const url = `${this.clientRefBase}/products/${productId}/coveramountranges`;
    const { data } = await this.client.post(url, payload, {
      headers: this.buildHeaders(),
    });
    return data as CoverAmountRangesResponse;
  }

  // ── 3. Cover Amount Details ──

  async getCoverAmountDetails(productId: string, idNumbers: string[]): Promise<CoverAmountDetailsResponse> {
    this.ensureLoaded();
    const url = `${this.clientRefBase}/products/${productId}/coveramountdetails`;
    const { data } = await this.client.post(url, idNumbers, {
      headers: this.buildHeaders(),
    });
    return data as CoverAmountDetailsResponse;
  }

  // ── 4. Policy Section Count ──

  async getPolicySectionCount(productCategoryId: string, clientId: string): Promise<PolicySectionCountResponse> {
    this.ensureLoaded();
    const url = `${this.refDataBase}/products/${productCategoryId}/policysectioncounts`;
    const { data } = await this.client.post(
      url,
      { id: clientId },
      { headers: this.buildHeaders(), params: this.defaultQueryParams() }
    );
    return data as PolicySectionCountResponse;
  }

  // ── 5. Dependent List ──

  async getDependentList(payload: DependentListRequest): Promise<DependentListResponse> {
    this.ensureLoaded();
    const url = `${this.clientRefBase}/products/dependentlists`;
    const { data } = await this.client.post(url, payload, {
      headers: this.buildHeaders(),
    });
    return data as DependentListResponse;
  }

  // ── 6. Generate Quote ──

  async generateQuote(productCode: string, payload: GenerateQuoteRequest): Promise<GenerateQuoteResponse> {
    this.ensureLoaded();
    const url = `${this.quoteAdminBase}/policies/${productCode}`;
    const { data } = await this.client.post(url, payload, {
      headers: this.buildHeaders(),
    });
    return data as GenerateQuoteResponse;
  }

  // ── 7. Issue Policy ──

  async issuePolicy(productCode: string, payload: IssuePolicyRequest): Promise<IssuePolicyResponse> {
    this.ensureLoaded();
    const url = `${this.issuePolicyBase}/quotes/${productCode}`;
    const { data } = await this.client.post(url, payload, {
      headers: this.buildHeaders(),
    });
    return data as IssuePolicyResponse;
  }

  // ── 8. Rejection Reasons ──

  async getRejectionReasons(featureType: string = '1'): Promise<RejectionReasonsResponse> {
    this.ensureLoaded();
    const url = `${this.refDataBase}/products/${featureType}/rejectionreasons`;
    const { data } = await this.client.get(url, {
      headers: this.buildHeaders(),
      params: this.defaultQueryParams(),
    });
    return data as RejectionReasonsResponse;
  }

  // ── 9. Get Banks ──

  async getBanks(): Promise<GetBanksResponse> {
    this.ensureLoaded();
    const url = `${this.refDataBase}/products/banks`;
    const { data } = await this.client.get(url, {
      headers: this.buildHeaders(),
      params: this.defaultQueryParams(),
    });
    return data as GetBanksResponse;
  }

  // ── 10. Education Content ──

  async getEducationContent(productId: string, type: 'quote' | 'claim' | 'admin'): Promise<EducationContentResponse> {
    this.ensureLoaded();
    const url = `${this.refDataBase}/products/${productId}/education/educationtypes/${type}`;
    const { data } = await this.client.get(url, {
      headers: this.buildHeaders(),
      params: this.defaultQueryParams(),
    });
    return data as EducationContentResponse;
  }

  // ── 11. Track Consent ──

  async trackConsent(productId: string, type: string, payload: TrackConsentRequest): Promise<TrackConsentResponse> {
    this.ensureLoaded();
    const url = `${this.refDataBase}/products/${productId}/education/consents/${type}`;
    const { data } = await this.client.put(url, payload, {
      headers: this.buildHeaders(),
      params: this.defaultQueryParams(),
    });
    return data as TrackConsentResponse;
  }

  // ── 12. Client Details (ICON) ──

  async getClientDetails(idNumber: string): Promise<ClientDetailsResponse> {
    this.ensureLoaded();
    const url = `${this.clientRefBase}/getclientdetails`;
    const { data } = await this.client.post(
      url,
      { idnumber: idNumber },
      { headers: this.buildHeaders() }
    );
    return data as ClientDetailsResponse;
  }
}

export const funeralInsuranceService = new FuneralInsuranceService();
