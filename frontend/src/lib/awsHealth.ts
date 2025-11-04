import { api } from './api';

export interface AwsServiceStatus {
  status: string;
  account?: string;
  bucketCount?: number;
}

export interface AwsHealthStatus {
  status: 'ok' | 'degraded' | 'error';
  services: {
    sts: AwsServiceStatus;
    s3: AwsServiceStatus;
    rekognition: AwsServiceStatus;
    textract: AwsServiceStatus;
  };
  timestamp: string;
}

/**
 * Check AWS services health status
 */
export async function checkAwsHealth(): Promise<AwsHealthStatus> {
  const response = await api.get('/healthz/aws');
  return response.data;
}

/**
 * Quick health check - returns true if all services are ok
 */
export async function isAwsHealthy(): Promise<boolean> {
  try {
    const health = await checkAwsHealth();
    return health.status === 'ok';
  } catch (error) {
    console.error('AWS health check failed:', error);
    return false;
  }
}

/**
 * Get list of degraded services
 */
export function getDegradedServices(health: AwsHealthStatus): string[] {
  const degraded: string[] = [];
  
  Object.entries(health.services).forEach(([serviceName, serviceStatus]) => {
    if (serviceStatus.status !== 'ok' && serviceStatus.status !== 'healthy') {
      degraded.push(serviceName);
    }
  });
  
  return degraded;
}

/**
 * Format service name for display
 */
export function formatServiceName(serviceName: string): string {
  const names: Record<string, string> = {
    sts: 'AWS STS (Authentication)',
    s3: 'AWS S3 (Storage)',
    rekognition: 'AWS Rekognition (Face Verification)',
    textract: 'AWS Textract (Document Analysis)',
  };
  
  return names[serviceName] || serviceName.toUpperCase();
}

