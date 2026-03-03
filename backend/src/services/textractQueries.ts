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
  const q = queries.map((qq) => ({ Text: qq.text, Alias: qq.alias.slice(0, 32), Pages: ['*'] }));
  const out = await textract.send(new StartDocumentAnalysisCommand({
    DocumentLocation: { S3Object: { Bucket: s3Bucket, Name: s3Key } },
    FeatureTypes: ['QUERIES', 'TABLES', 'FORMS'],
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
  
  // Build a map of block IDs to blocks for relationship lookups
  const blockMap = new Map<string, any>();
  for (const b of blocks) {
    if (b.Id) blockMap.set(b.Id, b);
  }
  
  // Find QUERY blocks and their linked QUERY_RESULT blocks
  for (const b of blocks) {
    if (b.BlockType === 'QUERY') {
      // Get the alias from the QUERY block
      const alias = b.Query?.Alias || b.Query?.Text || 'query';
      
      // Find the linked QUERY_RESULT via relationships
      const relationships = b.Relationships || [];
      for (const rel of relationships) {
        if (rel.Type === 'ANSWER') {
          for (const ansId of rel.Ids || []) {
            const answerBlock = blockMap.get(ansId);
            if (answerBlock && answerBlock.BlockType === 'QUERY_RESULT') {
              answers[alias] = { 
                text: (answerBlock.Text || '').trim(), 
                confidence: answerBlock.Confidence 
              };
            }
          }
        }
      }
    }
  }
  
  return answers;
}


