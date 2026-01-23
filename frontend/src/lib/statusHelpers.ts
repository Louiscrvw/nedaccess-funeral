export function getStatusColor(status: string): "default" | "primary" | "secondary" | "error" | "info" | "success" | "warning" {
  switch (status.toUpperCase()) {
    case 'DRAFT': return 'secondary';
    case 'SUBMITTED': return 'info';
    case 'PENDING_CORRECTION': return 'warning';
    case 'UNDER_REVIEW': return 'warning';
    case 'APPROVED': return 'success';
    case 'OFFERED': return 'warning';
    case 'ACCEPTED': return 'primary';
    case 'REJECTED': return 'error';
    case 'DECLINED': return 'error';
    case 'PROCESSING': return 'info';
    case 'FULFILLMENT': return 'info';
    case 'DISBURSEMENT': return 'success';
    default: return 'default';
  }
}

export function getStatusLabel(status: string): string {
  const labels: Record<string, string> = {
    'DRAFT': 'Draft',
    'SUBMITTED': 'Submitted',
    'PENDING_CORRECTION': 'Corrections Required',
    'UNDER_REVIEW': 'Under Review',
    'APPROVED': 'Approved',
    'OFFERED': 'Offer Made',
    'ACCEPTED': 'Accepted',
    'REJECTED': 'Rejected',
    'DECLINED': 'Declined',
    'PROCESSING': 'Processing',
    'FULFILLMENT': 'Fulfillment',
    'DISBURSEMENT': 'Disbursed',
  };
  return labels[status.toUpperCase()] || status;
}
