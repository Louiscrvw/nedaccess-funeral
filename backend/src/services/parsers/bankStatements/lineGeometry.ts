/**
 * LINE-block geometry utilities shared by geometry-based bank-statement parsers.
 *
 * Provides the same seam role that tableGrid.ts plays for TABLE-based parsers:
 * exported functions accept plain structured data so unit tests can drive them
 * with hand-crafted token arrays instead of raw Textract JSON.
 */

export interface LineToken {
  text: string;
  page: number;
  left: number;
  top: number;
  width: number;
  /** Precomputed left + width — used for right-edge band detection. */
  rightEdge: number;
}

/** Extract LINE blocks from a Textract block array as LineTokens. */
export function extractLineTokens(blocks: any[]): LineToken[] {
  const tokens: LineToken[] = [];
  for (const b of blocks) {
    if (b.BlockType !== 'LINE' || typeof b.Text !== 'string') continue;
    const bb = b.Geometry?.BoundingBox;
    if (!bb) continue;
    const left = bb.Left as number;
    const width = bb.Width as number;
    tokens.push({
      text: (b.Text as string).trim(),
      page: (b.Page as number) ?? 1,
      left,
      top: bb.Top as number,
      width,
      rightEdge: left + width,
    });
  }
  return tokens;
}

/**
 * Group LINE tokens into logical rows by clustering on Top position.
 *
 * Textract Top coordinates are page-relative (0–1).  Call this per-page rather
 * than across all pages to avoid merging rows from different pages that happen
 * to share the same fractional Top value.
 */
export function groupIntoRows(tokens: LineToken[], toleranceY = 0.003): LineToken[][] {
  if (tokens.length === 0) return [];

  const sorted = [...tokens].sort((a, b) => a.top - b.top);
  const rows: LineToken[][] = [];
  let current: LineToken[] = [sorted[0]!];
  let rowTop = sorted[0]!.top;

  for (let i = 1; i < sorted.length; i++) {
    const token = sorted[i]!;
    if (token.top - rowTop <= toleranceY) {
      current.push(token);
    } else {
      rows.push(current);
      current = [token];
      rowTop = token.top;
    }
  }
  rows.push(current);

  return rows;
}

/**
 * Split a sorted list of values into clusters wherever consecutive values
 * differ by more than gapThreshold.
 */
export function clusterValues(values: number[], gapThreshold = 0.05): number[][] {
  if (values.length === 0) return [];

  const sorted = [...values].sort((a, b) => a - b);
  const clusters: number[][] = [[sorted[0]!]];

  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1]!;
    const curr = sorted[i]!;
    if (curr - prev > gapThreshold) {
      clusters.push([curr]);
    } else {
      clusters[clusters.length - 1]!.push(curr);
    }
  }

  return clusters;
}

/**
 * Return the mean right-edge position of each cluster, sorted left to right.
 *
 * Used by the FNB OTC parser to find the amount / fee / balance column bands
 * without relying on hardcoded coordinates.
 */
export function clusterBandCenters(values: number[], gapThreshold = 0.05): number[] {
  return clusterValues(values, gapThreshold).map(
    cluster => cluster.reduce((s, v) => s + v, 0) / cluster.length,
  );
}
