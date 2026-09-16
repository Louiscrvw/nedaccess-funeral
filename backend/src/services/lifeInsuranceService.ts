import axios, { AxiosInstance } from 'axios';
import { v4 as uuidv4 } from 'uuid';
import { getServiceConfig } from '../queries/apiConfigurations';
import { logger } from '../utils/logger';
import { getLifeLocalMock, isLifeApiLive } from './lifeCoverLocalDev';
import { buildLifeGenerateQuotePayload } from './lifeQuoteBuilder';
import type { LifeCoverSelections } from './lifeCoverRules';

const SERVICE_KEY = 'NEDBANK_LIFE';
const TIMEOUT_MS = 30_000;

export type LifeQuoteResult = {
  resultCode: string;
  resultDescription: string;
  trackingId: string;
  netPremium: number;
  grossPremium: number;
  discountAmount: number;
  discountPercentage: number;
  adminFee: number;
  commissionPercent: number;
  commissionPayable: boolean;
  coverages: Array<{ id: string; label: string; currentAmt: number; modalPremAmt: number }>;
  live: boolean;
};

class LifeInsuranceService {
  private client: AxiosInstance;
  private config: Record<string, string> = {};
  private loaded = false;
  private environment = 'QA';

  constructor() {
    this.client = axios.create({ timeout: TIMEOUT_MS });
  }

  async loadConfig(environment = 'QA'): Promise<void> {
    this.environment = environment;
    try {
      this.config = await getServiceConfig(SERVICE_KEY, environment);
    } catch (err) {
      logger.warn('[LifeCoverService] Could not load api_configurations; using mock', {
        error: (err as Error).message,
      });
      this.config = {};
    }
    this.loaded = true;
  }

  private async ensureLoaded(): Promise<void> {
    if (!this.loaded) await this.loadConfig(this.environment);
  }

  private quoteBase(): string {
    return (this.config['QUOTE_BASE_URL'] || this.config['BASE_URL'] || '').replace(/\/$/, '');
  }

  private issueBase(): string {
    return (this.config['ISSUE_BASE_URL'] || this.config['BASE_URL'] || this.quoteBase()).replace(/\/$/, '');
  }

  isLive(): boolean {
    return isLifeApiLive(this.quoteBase());
  }

  private headers(): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      'x-ned-transaction-id': uuidv4(),
      ...(this.config['API_KEY'] ? { 'X-IBM-Client-Id': this.config['API_KEY'] } : {}),
      ...(this.config['API_SECRET'] ? { 'X-IBM-Client-Secret': this.config['API_SECRET'] } : {}),
    };
  }

  async generateQuoteForApplication(
    applicationId: number,
    productCode: string,
    distributionChannelCode: string,
  ): Promise<LifeQuoteResult> {
    await this.ensureLoaded();
    const { payload, selections } = await buildLifeGenerateQuotePayload({
      applicationId,
      productCode,
      distributionChannelCode,
    });

    if (!this.isLive()) {
      const mock = getLifeLocalMock('generateQuoteProgrammatic', selections) as LifeQuoteResult & {
        resultSet?: { resultCode: string; resultDescription: string };
      };
      return {
        resultCode: mock.resultSet?.resultCode ?? 'R00',
        resultDescription: mock.resultSet?.resultDescription ?? 'mock',
        trackingId: mock.trackingId,
        netPremium: mock.netPremium,
        grossPremium: mock.grossPremium,
        discountAmount: mock.discountAmount,
        discountPercentage: mock.discountPercentage,
        adminFee: mock.adminFee,
        commissionPercent: Number((mock as any).commissionPercent ?? selections.commissionPercent ?? 0),
        commissionPayable: Boolean((mock as any).commissionPayable ?? Number((mock as any).commissionPercent ?? 0) > 0),
        coverages: mock.coverages ?? [],
        live: false,
      };
    }

    const path = this.config['QUOTE_PATH'] || '/quotes/life';
    const url = `${this.quoteBase()}${path.startsWith('/') ? path : `/${path}`}`;
    const resp = await this.client.post(url, payload, { headers: this.headers() });
    return this.normaliseQuote(resp.data, selections);
  }

  async issuePolicyForApplication(applicationId: number, productCode: string): Promise<{
    resultCode: string;
    resultDescription: string;
    policyNumber?: string;
    status?: string;
    issuedAt?: string;
    live: boolean;
  }> {
    await this.ensureLoaded();
    if (!this.isLive()) {
      const mock = getLifeLocalMock('issuePolicyProgrammatic') as {
        resultSet?: { resultCode: string; resultDescription: string };
        policyNumber?: string;
        status?: string;
        issuedAt?: string;
      };
      return {
        resultCode: mock.resultSet?.resultCode ?? 'R00',
        resultDescription: mock.resultSet?.resultDescription ?? 'mock',
        policyNumber: mock.policyNumber,
        status: mock.status,
        issuedAt: mock.issuedAt,
        live: false,
      };
    }

    const path = this.config['ISSUE_PATH'] || '/policies/life';
    const url = `${this.issueBase()}${path.startsWith('/') ? path : `/${path}`}`;
    const resp = await this.client.post(
      url,
      { applicationId, productCode },
      { headers: this.headers() },
    );
    const data = resp.data as any;
    return {
      resultCode: data?.resultSet?.resultCode ?? data?.resultCode ?? 'R00',
      resultDescription: data?.resultSet?.resultDescription ?? data?.resultDescription ?? '',
      policyNumber: data?.policyNumber,
      status: data?.status,
      issuedAt: data?.issuedAt ?? new Date().toISOString(),
      live: true,
    };
  }

  private normaliseQuote(raw: any, sel: LifeCoverSelections): LifeQuoteResult {
    const resultCode = raw?.resultSet?.resultCode ?? raw?.resultCode ?? '';
    if (resultCode && resultCode !== 'R00') {
      return {
        resultCode,
        resultDescription: raw?.resultSet?.resultDescription ?? raw?.resultDescription ?? 'quote_failed',
        trackingId: '',
        netPremium: 0,
        grossPremium: 0,
        discountAmount: 0,
        discountPercentage: 0,
        adminFee: 0,
        commissionPercent: 0,
        commissionPayable: false,
        coverages: [],
        live: true,
      };
    }

    const mockFallback = getLifeLocalMock('generateQuoteProgrammatic', sel) as LifeQuoteResult;
    return {
      resultCode: resultCode || 'R00',
      resultDescription: raw?.resultSet?.resultDescription ?? 'OK',
      trackingId: raw?.trackingId ?? raw?.oLife?.[0]?.holding?.[0]?.policy?.[0]?.applicationInfo?.trackingID ?? '',
      netPremium: Number(raw?.netPremium ?? raw?.oLife?.[0]?.holding?.[0]?.policy?.[0]?.paymentAmt ?? mockFallback.netPremium),
      grossPremium: Number(raw?.grossPremium ?? mockFallback.grossPremium),
      discountAmount: Number(raw?.discountAmount ?? mockFallback.discountAmount),
      discountPercentage: Number(raw?.discountPercentage ?? mockFallback.discountPercentage),
      adminFee: Number(raw?.adminFee ?? mockFallback.adminFee),
      commissionPercent: Number(raw?.commissionPercent ?? mockFallback.commissionPercent ?? sel.commissionPercent ?? 0),
      commissionPayable: Boolean(
        raw?.commissionPayable ??
          Number(raw?.commissionPercent ?? mockFallback.commissionPercent ?? sel.commissionPercent ?? 0) > 0
      ),
      coverages: Array.isArray(raw?.coverages) ? raw.coverages : mockFallback.coverages,
      live: true,
    };
  }
}

export const lifeInsuranceService = new LifeInsuranceService();
