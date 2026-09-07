import axios, { AxiosInstance } from 'axios';
import { v4 as uuidv4 } from 'uuid';
import { getServiceConfig } from '../queries/apiConfigurations';
import { logger } from '../utils/logger';
import { logExternalApiCall } from './externalApiCallLogger';
import { getActorUserId } from '../utils/requestActorContext';
import { getPayloadTemplateJson } from './funeralPayloadTemplateCache';
import { buildTemplateContext, resolveTemplateJson } from './payloadTemplateResolver';
import { buildGenerateQuotePayload } from './funeralQuoteBuilder';
import { buildIssuePolicyPayload } from './funeralIssuePolicyBuilder';
import { getFuneralLocalMock, isFuneralApiLive } from './funeralLocalDev';
import { maybeFireNedbankApiAlert } from './nedbankApiAlertService';
import type {
  IssuePolicyOLifEPayload,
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
  GetBanksResponse,
  EducationContentResponse,
  TrackConsentRequest,
  TrackConsentResponse,
  ClientDetailsResponse,
} from '../types/nedbank/funeral.types';

const SERVICE_KEY = 'NEDBANK_FUNERAL';
const TIMEOUT_MS = 30_000;

/**
 * Extracts the Nedbank quote/policy tracking ID from the raw (unmasked) request
 * or response body before PII masking runs. Must be called before logExternalApiCall.
 *
 * - generateQuote / generateQuoteProgrammatic → trackingID lives in the response
 * - issuePolicy / issuePolicyProgrammatic     → TrackingID lives in the request
 */
function extractTrackingId(operation: string, requestBody: unknown, responseBody: unknown): string | null {
  try {
    if (operation === 'generateQuote' || operation === 'generateQuoteProgrammatic') {
      const r = responseBody as any;
      return r?.oLife?.[0]?.holding?.[0]?.policy?.[0]?.applicationInfo?.trackingID ?? null;
    }
    if (operation === 'issuePolicy' || operation === 'issuePolicyProgrammatic') {
      const r = requestBody as any;
      return r?.OLifE?.[0]?.Holding?.[0]?.Policy?.[0]?.ApplicationInfo?.TrackingID ?? null;
    }
  } catch {
    // Never let extraction break the call flow
  }
  return null;
}

class FuneralInsuranceService {
  private client: AxiosInstance;
  private config: Record<string, string> = {};
  private loaded = false;
  private environment: string = 'QA';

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
    this.environment = environment;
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
    productCategoryId:      string;
    epcProductIdTcs:        string;
    epcProductIdFixed30k:   string;
    epcProductIdFixedFamily: string;
  } {
    this.ensureLoaded();
    return {
      productCategoryId:       this.config['PRODUCT_CATEGORY_ID']           || 'FUN',
      epcProductIdTcs:         this.config['EPC_PRODUCT_ID_TCS']            || '1390',
      epcProductIdFixed30k:    this.config['EPC_PRODUCT_ID_FIXED_30K']      || '4232',
      epcProductIdFixedFamily: this.config['EPC_PRODUCT_ID_FIXED_FAMILY']   || '4229',
    };
  }

  getDistributionChannelCode(): string {
    this.ensureLoaded();
    return this.config['DISTRIBUTION_CHANNEL_CODE'] || 'NEDNAM';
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

  private async request<T>(params: {
    operation: string;
    method: 'GET' | 'POST' | 'PUT';
    url: string;
    headers: Record<string, string>;
    query?: Record<string, unknown>;
    body?: unknown;
    /** When true the body is sent as-is; no DB template lookup is performed. */
    skipTemplate?: boolean;
    templateContext?: {
      applicationId?: number | undefined;
      params?: Record<string, unknown>;
      body?: unknown;
    };
  }): Promise<T> {
    if (!isFuneralApiLive(this.config['BASE_URL'] || '')) {
      return getFuneralLocalMock(params.operation) as T;
    }

    const start = Date.now();
    const logContext = {
      applicationId: params.templateContext?.applicationId ?? null,
      actorUserId: getActorUserId() ?? null,
    };
    let resolvedRequestBody: unknown = params.body; // tracks what was actually sent, for error logging
    try {
      const { operation, method, url, headers, query, body, templateContext } = params;
      let data: unknown;
      if (method === 'GET') {
        const resp = await this.client.get(url, { headers, params: query });
        data = resp.data;
        await logExternalApiCall({
          serviceKey: SERVICE_KEY,
          environment: this.environment,
          operation,
          method,
          url,
          correlationId: headers['x-ned-transaction-id'] ?? null,
          applicationId: logContext.applicationId,
          actorUserId: logContext.actorUserId,
          query,
          requestHeaders: headers,
          statusCode: resp.status,
          durationMs: Date.now() - start,
          responseHeaders: resp.headers,
          responseBody: resp.data,
        });
        void maybeFireNedbankApiAlert({
          operation,
          responseBody: resp.data,
          correlationId: headers['x-ned-transaction-id'] ?? '',
          environment: this.environment,
        });
        return data as T;
      }
      if (method === 'POST') {
        const templateJson = params.skipTemplate ? null : await getPayloadTemplateJson({
          serviceKey: SERVICE_KEY,
          environment: this.environment,
          operation,
        });

        let requestBody: unknown = body;
        if (templateJson) {
          let parsed: unknown;
          try {
            parsed = JSON.parse(templateJson);
          } catch {
            parsed = {};
          }
          const ctx = await buildTemplateContext({
            applicationId: templateContext?.applicationId,
            base: {
              params: templateContext?.params ?? {},
              body: templateContext?.body ?? body,
            },
          });
          requestBody = resolveTemplateJson(parsed, ctx);
        }
        resolvedRequestBody = requestBody;

        const resp = await this.client.post(url, requestBody, { headers, params: query });
        data = resp.data;
        await logExternalApiCall({
          serviceKey: SERVICE_KEY,
          environment: this.environment,
          operation,
          method,
          url,
          correlationId: headers['x-ned-transaction-id'] ?? null,
          applicationId: logContext.applicationId,
          actorUserId: logContext.actorUserId,
          trackingId: extractTrackingId(operation, requestBody, resp.data),
          query,
          requestHeaders: headers,
          requestBody: requestBody,
          statusCode: resp.status,
          durationMs: Date.now() - start,
          responseHeaders: resp.headers,
          responseBody: resp.data,
        });
        void maybeFireNedbankApiAlert({
          operation,
          responseBody: resp.data,
          correlationId: headers['x-ned-transaction-id'] ?? '',
          environment: this.environment,
        });
        return data as T;
      }
      // PUT
      const templateJson = await getPayloadTemplateJson({
        serviceKey: SERVICE_KEY,
        environment: this.environment,
        operation,
      });

      let requestBody: unknown = body;
      if (templateJson) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(templateJson);
        } catch {
          parsed = {};
        }
        const ctx = await buildTemplateContext({
          applicationId: templateContext?.applicationId,
          base: {
            params: templateContext?.params ?? {},
            body: templateContext?.body ?? body,
          },
        });
        requestBody = resolveTemplateJson(parsed, ctx);
      }
      resolvedRequestBody = requestBody;

      const resp = await this.client.put(url, requestBody, { headers, params: query });
      data = resp.data;
      await logExternalApiCall({
          serviceKey: SERVICE_KEY,
          environment: this.environment,
          operation,
          method,
          url,
          correlationId: headers['x-ned-transaction-id'] ?? null,
          applicationId: logContext.applicationId,
          actorUserId: logContext.actorUserId,
          query,
          requestHeaders: headers,
          requestBody: requestBody,
          statusCode: resp.status,
          durationMs: Date.now() - start,
          responseHeaders: resp.headers,
          responseBody: resp.data,
        });
      void maybeFireNedbankApiAlert({
        operation,
        responseBody: resp.data,
        correlationId: headers['x-ned-transaction-id'] ?? '',
        environment: this.environment,
      });
      return data as T;
    } catch (err: any) {
      await logExternalApiCall({
        serviceKey: SERVICE_KEY,
        environment: this.environment,
        operation: params.operation,
        method: params.method,
        url: params.url,
        correlationId: params.headers['x-ned-transaction-id'] ?? null,
        applicationId: logContext.applicationId,
        actorUserId: logContext.actorUserId,
        trackingId: extractTrackingId(params.operation, resolvedRequestBody, err?.response?.data),
        query: params.query,
        requestHeaders: params.headers,
        requestBody: resolvedRequestBody,
        statusCode: err?.response?.status ?? null,
        durationMs: Date.now() - start,
        responseHeaders: err?.response?.headers,
        responseBody: err?.response?.data,
        error: { message: err?.message, code: err?.code, data: err?.response?.data },
      });
      throw err;
    }
  }

  // ── 1. Maximum Dependents ──

  async getMaximumDependents(productId: string, isMMCovered: boolean): Promise<MaximumDependentsResponse> {
    this.ensureLoaded();
    const url = `${this.clientRefBase}/products/${productId}/maximumdependents`;
    const headers = this.buildHeaders();
    return await this.request<MaximumDependentsResponse>({
      operation: 'getMaximumDependents',
      method: 'GET',
      url,
      headers,
      query: { isMMCovered },
    });
  }

  // ── 2. Cover Amount Ranges ──

  async getCoverAmountRanges(productId: string, payload: CoverAmountRangesRequest, applicationId?: number): Promise<CoverAmountRangesResponse> {
    this.ensureLoaded();
    const url = `${this.clientRefBase}/products/${productId}/coveramountranges`;
    const headers = this.buildHeaders();
    return await this.request<CoverAmountRangesResponse>({
      operation: 'getCoverAmountRanges',
      method: 'POST',
      url,
      headers,
      skipTemplate: true,
      body: payload,
      templateContext: { applicationId },
    });
  }

  // ── 3. Cover Amount Details (template-backed, used by admin test) ──

  async getCoverAmountDetails(productId: string, idNumbers: string[], applicationId?: number): Promise<CoverAmountDetailsResponse> {
    this.ensureLoaded();
    const url = `${this.clientRefBase}/products/${productId}/coveramountdetails`;
    const headers = this.buildHeaders();
    return await this.request<CoverAmountDetailsResponse>({
      operation: 'getCoverAmountDetails',
      method: 'POST',
      url,
      headers,
      templateContext: { applicationId, params: { productId }, body: idNumbers },
      body: idNumbers,
    });
  }

  // ── 3b. Consumer Cover Amount Details (no template — raw array body) ──
  // Used by the /consumer-cover-check route. Uses a unique operation name so
  // no stored payload template interferes with the plain JSON array body.

  async getConsumerCoverAmountDetails(productId: string, idNumbers: string[]): Promise<CoverAmountDetailsResponse> {
    this.ensureLoaded();
    const url = `${this.clientRefBase}/products/${productId}/coveramountdetails`;
    const headers = this.buildHeaders();
    return await this.request<CoverAmountDetailsResponse>({
      operation: 'getConsumerCoverAmountDetails',
      method: 'POST',
      url,
      headers,
      body: idNumbers,
    });
  }

  // ── 4. Policy Section Count ──

  async getPolicySectionCount(productCategoryId: string, clientId: string, applicationId?: number): Promise<PolicySectionCountResponse> {
    this.ensureLoaded();
    const url = `${this.refDataBase}/products/${productCategoryId}/policysectioncounts`;
    const headers = this.buildHeaders();
    return await this.request<PolicySectionCountResponse>({
      operation: 'getPolicySectionCount',
      method: 'POST',
      url,
      headers,
      query: this.defaultQueryParams(),
      skipTemplate: true,
      body: { id: clientId },
      templateContext: { applicationId },
    });
  }

  // ── 5. Dependent List ──

  async getDependentList(payload: DependentListRequest, applicationId?: number): Promise<DependentListResponse> {
    this.ensureLoaded();
    const url = `${this.clientRefBase}/products/dependentlists`;
    const headers = this.buildHeaders();
    return await this.request<DependentListResponse>({
      operation: 'getDependentList',
      method: 'POST',
      url,
      headers,
      skipTemplate: true,
      body: payload,
      templateContext: { applicationId },
    });
  }

  // ── 6. Generate Quote ──

  async generateQuote(productCode: string, payload: GenerateQuoteRequest, applicationId?: number): Promise<GenerateQuoteResponse> {
    this.ensureLoaded();
    const url = `${this.issuePolicyBase}/quotes/funeral`;
    const headers = this.buildHeaders();
    return await this.request<GenerateQuoteResponse>({
      operation: 'generateQuote',
      method: 'POST',
      url,
      headers,
      templateContext: { applicationId, params: { productCode }, body: payload },
      body: payload,
    });
  }

  /**
   * Generate quote using programmatic payload builder (recommended).
   * This builds the OLifE payload dynamically based on application data,
   * including only the coverages that were actually selected.
   */
  async generateQuoteForApplication(applicationId: number, productCode: string, agentUserCode: string): Promise<GenerateQuoteResponse> {
    this.ensureLoaded();
    const url = `${this.issuePolicyBase}/quotes/funeral`;
    const headers = this.buildHeaders();

    // Build payload programmatically
    const payload = await buildGenerateQuotePayload({
      applicationId,
      productCode,
      agentUserCode,
      distributionChannelCode: this.getDistributionChannelCode(),
    });

    return await this.request<GenerateQuoteResponse>({
      operation: 'generateQuoteProgrammatic',
      method: 'POST',
      url,
      headers,
      templateContext: { applicationId, params: { productCode }, body: payload },
      body: payload as any,
    });
  }

  // ── 7. Issue Policy ──

  async issuePolicy(productCode: string, payload: IssuePolicyRequest, applicationId?: number): Promise<IssuePolicyResponse> {
    this.ensureLoaded();
    const url = `${this.quoteAdminBase}/policies/funeral`;
    const headers = this.buildHeaders();
    return await this.request<IssuePolicyResponse>({
      operation: 'issuePolicy',
      method: 'POST',
      url,
      headers,
      templateContext: { applicationId, params: { productCode }, body: payload },
      body: payload,
    });
  }

  /**
   * Issue policy using programmatic payload builder (recommended).
   * Bypasses template lookup by using a distinct operation name.
   */
  async issuePolicyProgrammatic(applicationId: number, productCode: string, agentUserCode: string): Promise<IssuePolicyResponse> {
    this.ensureLoaded();
    const url = `${this.quoteAdminBase}/policies/funeral`;
    const headers = this.buildHeaders();

    const payload: IssuePolicyOLifEPayload = await buildIssuePolicyPayload({ applicationId, productCode, agentUserCode });
    const body = payload;

    return await this.request<IssuePolicyResponse>({
      operation: 'issuePolicyProgrammatic',
      method: 'POST',
      url,
      headers,
      templateContext: { applicationId, params: { productCode }, body: payload },
      body: payload as any,
    });
  }

  // ── 9. Get Banks ──

  async getBanks(): Promise<GetBanksResponse> {
    this.ensureLoaded();
    const url = `${this.refDataBase}/products/banks`;
    const headers = this.buildHeaders();
    return await this.request<GetBanksResponse>({
      operation: 'getBanks',
      method: 'GET',
      url,
      headers,
      query: this.defaultQueryParams(),
    });
  }

  // ── 10. Education Content ──

  async getEducationContent(productId: string, type: 'quote' | 'claim' | 'admin'): Promise<EducationContentResponse> {
    this.ensureLoaded();
    const url = `${this.refDataBase}/products/${productId}/education/educationtypes/${type}`;
    const headers = this.buildHeaders();
    return await this.request<EducationContentResponse>({
      operation: 'getEducationContent',
      method: 'GET',
      url,
      headers,
      query: this.defaultQueryParams(),
    });
  }

  // ── 11. Track Consent ──

  async trackConsent(productId: string, type: string, payload: TrackConsentRequest, applicationId?: number): Promise<TrackConsentResponse> {
    this.ensureLoaded();
    const url = `${this.refDataBase}/products/${productId}/education/consents/${type}`;
    const headers = this.buildHeaders();
    return await this.request<TrackConsentResponse>({
      operation: 'trackConsent',
      method: 'PUT',
      url,
      headers,
      query: this.defaultQueryParams(),
      templateContext: { applicationId, params: { productId, type }, body: payload },
      body: payload,
    });
  }

  // ── 12. Client Details (ICON) ──

  async getClientDetails(idNumber: string, applicationId?: number): Promise<ClientDetailsResponse> {
    this.ensureLoaded();
    const url = `${this.clientRefBase}/getclientdetails`;
    const headers = this.buildHeaders();
    return await this.request<ClientDetailsResponse>({
      operation: 'getClientDetails',
      method: 'POST',
      url,
      headers,
      templateContext: { applicationId, params: { idNumber }, body: { idnumber: idNumber } },
      body: { idnumber: idNumber },
    });
  }

  // ── 13. Broker Accreditation ──

  /**
   * Check whether a broker (agent) is accredited to sell funeral products.
   * Calls /staff/accreditations/policies/1390 — a single call covers all funeral
   * product codes (1390, 4229, 4232). Returns true when resultCode is R00.
   */
  async checkBrokerAccreditation(agentNumber: string): Promise<{ accredited: boolean }> {
    this.ensureLoaded();
    const url = `${this.quoteAdminBase}/staff/accreditations/policies/1390`;
    const headers = this.buildHeaders();
    const body = {
      oLifE: [
        {
          Party: [
            {
              PartyKey: { value: agentNumber },
              id: 'BROKER',
            },
          ],
          Relation: [
            {
              id: 'BROKER',
              RelationRoleCode: {
                tc: 83,
                value: 'OLI_REL_BROKER',
              },
            },
          ],
        },
      ],
    };

    const response = await this.request<{ resultSet?: { resultCode?: string; resultDescription?: string }; data?: unknown }>({
      operation: 'checkBrokerAccreditation',
      method: 'POST',
      url,
      headers,
      body,
      skipTemplate: true,
    });

    const accredited = response?.resultSet?.resultCode === 'R00';
    return { accredited };
  }
}

export const funeralInsuranceService = new FuneralInsuranceService();
