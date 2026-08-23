/**
 * Get color for application status chip
 * 
 * NOTE: Application statuses are now product-dependent and defined in workflow JSON files.
 * This function provides default colors for commonly used states across products.
 * Unknown states will display with 'default' color and show the raw state value.
 */
export function getStatusColor(status: string | null | undefined): "default" | "primary" | "secondary" | "error" | "info" | "success" | "warning" {
  if (!status) return 'default';
  switch (status.toUpperCase()) {
    // Initial/Draft states
    case 'DRAFT': return 'secondary';
    case 'APPLICATION': return 'secondary'; // New workflow initial state (replaces DRAFT)
    
    // Submitted/Processing states
    case 'SUBMITTED': return 'info';
    case 'UNDER_REVIEW': return 'warning';
    case 'PROCESSING': return 'info';
    
    // Correction/Pending states
    case 'PENDING_CORRECTION': return 'warning';
    case 'PENDING_INFORMATION': return 'warning';
    case 'PENDING_DOCUMENTS': return 'warning';
    case 'PENDING_CREDIT_APPROVAL': return 'warning';
    
    // Approval states
    case 'APPROVED': return 'success';
    case 'OFFERED': return 'warning';
    case 'ACCEPTED': return 'primary';
    
    // Credit decline / Offer rejection / lapse states
    case 'CREDIT_DECLINED': return 'error';
    case 'OFFER_REJECTED': return 'error';
    case 'OFFER_EXPIRED': return 'error';
    case 'REFERRED': return 'warning';
    case 'CANCELLED': return 'error';
    case 'RETURNED': return 'warning';
    
    // Completion states
    case 'FULFILLMENT': return 'info';
    case 'DISBURSEMENT': return 'success';
    case 'COMPLETED': return 'success';
    case 'ONBOARDED': return 'success';
    
    default: return 'default'; // Unknown state - will display raw value
  }
}

/**
 * Get human-readable label for application status
 * 
 * NOTE: Application statuses are now product-dependent and defined in workflow JSON files.
 * This function provides default labels for commonly used states across products.
 * Unknown states will display as title-cased raw value (e.g., "MY_STATE" → "My State").
 */
export function getStatusLabel(status: string | null | undefined): string {
  if (!status) return 'Unknown';
  const labels: Record<string, string> = {
    // Initial/Draft states
    'DRAFT': 'Draft',
    'APPLICATION': 'In Progress', // New workflow initial state
    
    // Submitted/Processing states
    'SUBMITTED': 'Submitted',
    'UNDER_REVIEW': 'Under Review',
    'PROCESSING': 'Processing',
    
    // Correction/Pending states
    'PENDING_CORRECTION': 'Corrections Required',
    'PENDING_INFORMATION': 'Pending Information',
    'PENDING_DOCUMENTS': 'Pending Documents',
    'PENDING_CREDIT_APPROVAL': 'Credit Review',
    
    // Approval states
    'APPROVED': 'Approved',
    'OFFERED': 'Offer Made',
    'ACCEPTED': 'Accepted',
    
    // Credit decline / Offer rejection / lapse states
    'CREDIT_DECLINED': 'Credit Declined',
    'OFFER_REJECTED': 'Offer Rejected',
    'OFFER_EXPIRED': 'Offer Expired',
    'REFERRED': 'Referred',
    'CANCELLED': 'Cancelled',
    'RETURNED': 'Returned',
    
    // Completion states
    'FULFILLMENT': 'Fulfillment',
    'DISBURSEMENT': 'Disbursed',
    'COMPLETED': 'Completed',
    'ONBOARDED': 'Onboarded',
  };
  
  const upperStatus = status.toUpperCase();
  if (labels[upperStatus]) {
    return labels[upperStatus];
  }
  
  // Fallback: Convert UNDER_SCORE_FORMAT to Title Case
  return status
    .split('_')
    .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}
