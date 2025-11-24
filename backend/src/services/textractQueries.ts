import { StartDocumentAnalysisCommand, GetDocumentAnalysisCommand } from '@aws-sdk/client-textract';
import { textract } from '../config/aws';

export async function startQueriesAnalysis(
  s3Bucket: string,
  s3Key: string,
  queries: Array<{ text: string; alias: string }>
): Promise<string> {
  if (!textract) {
    throw new Error('Textract client not initialized');
  }
  const q = queries.map((qq) => ({ Text: qq.text, Alias: qq.alias.slice(0, 32), Pages: ['1'] }));
  const out = await textract.send(new StartDocumentAnalysisCommand({
    DocumentLocation: { S3Object: { Bucket: s3Bucket, Name: s3Key } },
    FeatureTypes: ['QUERIES', 'TABLES'],
    QueriesConfig: { Queries: q as any },
  } as any));
  return out.JobId!;
}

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

export function extractQueryAnswers(blocks: any[]): Record<string, { text: string; confidence?: number }> {
  const answers: Record<string, { text: string; confidence?: number }> = {};
  const map = new Map<string, any>();
  for (const b of blocks) if (b.Id) map.set(b.Id, b);
  for (const b of blocks) {
    if (b.BlockType === 'QUERY_RESULT') {
      const qid = b.Query?.Alias || b.Query?.Text || 'query';
      answers[qid] = { text: (b.Text || '').trim(), confidence: b.Confidence };
    }
  }
  return answers;
}


