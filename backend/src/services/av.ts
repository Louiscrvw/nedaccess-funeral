// Very simple AV stub. Replace with ClamAV integration later.
export type AvResult = 'CLEAN' | 'INFECTED' | 'PENDING';

export async function scanFile(_filePath: string): Promise<AvResult> {
  // TODO: Wire to ClamAV daemon and return actual result
  return 'CLEAN';
}


