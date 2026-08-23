import { StartDocumentAnalysisCommand, GetDocumentAnalysisCommand } from '@aws-sdk/client-textract';
import { textract } from '../config/aws';
import { retryWithBackoff } from '../utils/awsErrorHandler';

// ─── Types ────────────────────────────────────────────────────────────────────

/** A single phrasing result returned by Textract QUERIES. */
export interface QueryPhrasingResult {
  text: string;
  confidence?: number;
  /** The exact query phrase that produced this result (for debugging). */
  phrase: string;
}

/**
 * V2 query_results shape: one entry per logical alias.
 * `winner` is the highest-confidence non-empty phrasing result.
 * `phrasings` contains all individual results (including empty ones).
 */
export type QueryResultsV2 = Record<string, {
  winner: QueryPhrasingResult;
  phrasings: QueryPhrasingResult[];
}>;

// ─── Additional phrasings per alias ──────────────────────────────────────────

/**
 * Extra query phrasings per logical alias, specific to Namibian dealer
 * invoice layouts. The primary phrasing lives in VehicleFinance.json.
 * These extras are expanded before submitting to Textract and grouped
 * back by base alias in extractQueryAnswers().
 */
const INVOICE_EXTRA_PHRASINGS: Record<string, string[]> = {
  vehicle_price: [
    'What is the subtotal including VAT?',
    'What is the vehicle price including VAT?',
    'What is the total cost of the vehicle?',
    'What is the price?',
  ],
  total_price: [
    'What is the grand total amount?',
    'What is the total amount payable?',
  ],
  supplier_name: [
    'What is the name of the dealership?',
    'What is the supplier name?',
    'Who issued this invoice?',
    'What company issued this document?',
  ],
  invoice_number: [
    'What is the invoice number?',
    'What is the quote number?',
    'What is the reference number?',
    'What is the document reference?',
  ],
  vehicle_make: [
    'What is the vehicle make?',
    'What is the manufacturer?',
    'What brand is this vehicle?',
  ],
  vehicle_model: [
    'What is the vehicle model?',
    'What is the vehicle description?',
    'What model of vehicle is this?',
  ],
};

// ─── startQueriesAnalysis ─────────────────────────────────────────────────────

/**
 * Starts a Textract ANALYZE_DOCUMENT job with QUERIES + TABLES + FORMS.
 * Each alias is expanded with additional phrasings (suffixed __1, __2, …)
 * so extractQueryAnswers() can group and pick the best result per alias.
 */
export async function startQueriesAnalysis(
  s3Bucket: string,
  s3Key: string,
  queries: Array<{ text: string; alias: string }>
): Promise<string> {
  if (!textract) {
    throw new Error('Textract client not initialized');
  }

  const expanded: Array<{ Text: string; Alias: string; Pages: string[] }> = [];
  for (const qq of queries) {
    // Primary phrasing — alias as-is (max 32 chars per Textract limit)
    expanded.push({ Text: qq.text, Alias: qq.alias.slice(0, 32), Pages: ['*'] });
    // Additional phrasings with __N suffix
    const extra = INVOICE_EXTRA_PHRASINGS[qq.alias] ?? [];
    extra.forEach((phrase, i) => {
      const suffixedAlias = `${qq.alias}__${i + 1}`.slice(0, 32);
      expanded.push({ Text: phrase, Alias: suffixedAlias, Pages: ['*'] });
    });
  }

  const out = await retryWithBackoff(
    async () => textract!.send(new StartDocumentAnalysisCommand({
      DocumentLocation: { S3Object: { Bucket: s3Bucket, Name: s3Key } },
      FeatureTypes: ['QUERIES', 'TABLES', 'FORMS'],
      QueriesConfig: { Queries: expanded as any },
    } as any)),
    { maxAttempts: 3 }
  );

  return out.JobId!;
}

// ─── pollQueriesResult ────────────────────────────────────────────────────────

export async function pollQueriesResult(jobId: string, timeoutMs = 120_000): Promise<any> {
  if (!textract) {
    throw new Error('Textract client not initialized');
  }
  const t0 = Date.now();
  let nextToken: string | undefined;
  const pages: any[] = [];
  for (;;) {
    const out = await textract.send(new GetDocumentAnalysisCommand({ JobId: jobId, NextToken: nextToken }));
    if (out.Blocks) pages.push(...out.Blocks);
    if ((out.JobStatus === 'SUCCEEDED' || out.JobStatus === 'FAILED') && !out.NextToken) {
      return { status: out.JobStatus, blocks: pages };
    }
    if (Date.now() - t0 > timeoutMs) throw new Error('textract_timeout');
    await new Promise((r) => setTimeout(r, 2000));
    nextToken = out.NextToken as string | undefined;
  }
}

// ─── extractQueryAnswers ──────────────────────────────────────────────────────

/**
 * Extracts QUERY_RESULT blocks and groups them by logical (base) alias.
 * Phrasing aliases like vehicle_price__1, vehicle_price__2 are collapsed
 * back into the base alias `vehicle_price`. The winner is the highest-
 * confidence non-empty result across all phrasings.
 */
export function extractQueryAnswers(blocks: any[]): QueryResultsV2 {
  const blockMap = new Map<string, any>();
  for (const b of blocks) {
    if (b.Id) blockMap.set(b.Id, b);
  }

  // Collect raw hits: suffixed alias → { text, confidence, phrase }
  const raw: Record<string, QueryPhrasingResult> = {};

  for (const b of blocks) {
    if (b.BlockType !== 'QUERY') continue;
    const alias: string = b.Query?.Alias ?? b.Query?.Text ?? 'query';
    const phrase: string = b.Query?.Text ?? '';

    for (const rel of b.Relationships ?? []) {
      if (rel.Type !== 'ANSWER') continue;
      for (const ansId of rel.Ids ?? []) {
        const ans = blockMap.get(ansId);
        if (ans?.BlockType === 'QUERY_RESULT') {
          raw[alias] = {
            text: (ans.Text ?? '').trim(),
            confidence: ans.Confidence,
            phrase,
          };
        }
      }
    }
  }

  // Group by base alias (strip __N suffix)
  const grouped: Record<string, QueryPhrasingResult[]> = {};
  for (const [alias, result] of Object.entries(raw)) {
    const base = alias.replace(/__\d+$/, '');
    if (!grouped[base]) grouped[base] = [];
    grouped[base].push(result);
  }

  // Build V2 structure per base alias
  const out: QueryResultsV2 = {};
  for (const [base, hits] of Object.entries(grouped)) {
    const nonEmpty = hits.filter(h => h.text.length > 0);
    const winner: QueryPhrasingResult = nonEmpty.length > 0
      ? nonEmpty.reduce((best, h) =>
          (h.confidence ?? 0) > (best.confidence ?? 0) ? h : best
        )
      : { text: '', confidence: 0, phrase: '' };
    out[base] = { winner, phrasings: hits };
  }

  return out;
}
