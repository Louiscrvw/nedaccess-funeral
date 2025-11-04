type DemoStatus = 'SUBMITTED' | 'PROCESSING';

const STORAGE_KEY = 'demo_application_statuses_v1';

function readStore(): Record<string, DemoStatus> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeStore(store: Record<string, DemoStatus>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // ignore
  }
}

export function getDemoStatus(applicationId: number | string): DemoStatus | undefined {
  const store = readStore();
  return store[String(applicationId)];
}

export function setDemoStatus(applicationId: number | string, status: DemoStatus): void {
  const store = readStore();
  store[String(applicationId)] = status;
  writeStore(store);
}


