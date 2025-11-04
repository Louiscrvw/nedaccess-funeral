/**
 * FormDocument - Professional document renderer for form templates
 * Designed for preview, printing, and PDF generation
 */

import { Box, Typography, Table, TableBody, TableRow, TableCell, Paper } from '@mui/material';
import type { FormJson, BaseSection, FieldBase } from '../types/form';
import { format } from 'date-fns';

export interface FormDocumentProps {
  formDefinition: FormJson;
  formData: Record<string, any>;
  applicationInfo?: {
    id: string;
    referenceNumber?: string;
    submittedAt?: string;
    applicantName?: string;
    applicantEmail?: string;
  };
  hidePrintButton?: boolean;
}

export function FormDocument({ formDefinition, formData, applicationInfo }: FormDocumentProps) {
  const formatDate = (dateString?: string) => {
    if (!dateString) return 'N/A';
    try {
      return format(new Date(dateString), 'dd MMM yyyy, HH:mm');
    } catch {
      return dateString;
    }
  };

  const formatFieldValue = (value: any, field: FieldBase): string => {
    if (value === null || value === undefined || value === '') return '-';
    
    switch (field.type) {
      case 'boolean':
        return value ? 'Yes' : 'No';
      case 'date':
        try {
          return format(new Date(value), 'dd MMM yyyy');
        } catch {
          return String(value);
        }
      case 'signature':
        return '[Signature]';
      default:
        return String(value);
    }
  };

  const renderField = (field: FieldBase, sectionKey: string) => {
    const fieldKey = `${sectionKey}.${field.key}`;
    const value = formData[fieldKey];
    
    // Skip if no value
    if (value === null || value === undefined || value === '') return null;

    return (
      <TableRow key={fieldKey}>
        <TableCell 
          sx={{ 
            fontWeight: 600, 
            width: '40%',
            verticalAlign: 'top',
            borderBottom: '1px solid #e0e0e0',
            py: 1.5
          }}
        >
          {field.label}
          {field.required && <span style={{ color: '#d32f2f' }}>*</span>}
        </TableCell>
        <TableCell 
          sx={{ 
            borderBottom: '1px solid #e0e0e0',
            py: 1.5
          }}
        >
          {formatFieldValue(value, field)}
        </TableCell>
      </TableRow>
    );
  };

  const renderSection = (section: BaseSection) => {
    const hasData = section.fields.some(field => {
      const fieldKey = `${section.key}.${field.key}`;
      const value = formData[fieldKey];
      return value !== null && value !== undefined && value !== '';
    });

    if (!hasData) return null;

    return (
      <Box key={section.key} sx={{ mb: 4 }}>
        <Typography variant="h6" sx={{ mb: 2, fontWeight: 700, color: '#1976d2' }}>
          {section.title}
        </Typography>
        {section.description && (
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            {section.description}
          </Typography>
        )}
        <Table size="small" sx={{ mb: 2 }}>
          <TableBody>
            {section.fields.map(field => renderField(field, section.key))}
          </TableBody>
        </Table>
      </Box>
    );
  };

  return (
    <Box
      sx={{
        bgcolor: 'white',
        color: 'black',
        maxWidth: '210mm', // A4 width
        mx: 'auto',
        '@media print': {
          maxWidth: '100%',
          boxShadow: 'none',
        },
      }}
    >
      {/* Header */}
      <Box sx={{ mb: 4, pb: 3, borderBottom: '3px solid #1976d2' }}>
        <Typography variant="h4" sx={{ fontWeight: 700, mb: 1 }}>
          {formDefinition.title}
        </Typography>
        {applicationInfo && (
          <Box sx={{ mt: 2 }}>
            {applicationInfo.referenceNumber && (
              <Typography variant="body2" color="text.secondary">
                <strong>Reference Number:</strong> {applicationInfo.referenceNumber}
              </Typography>
            )}
            {applicationInfo.submittedAt && (
              <Typography variant="body2" color="text.secondary">
                <strong>Submitted:</strong> {formatDate(applicationInfo.submittedAt)}
              </Typography>
            )}
          </Box>
        )}
      </Box>

      {/* Applicant Information */}
      {applicationInfo && (applicationInfo.applicantName || applicationInfo.applicantEmail) && (
        <Box sx={{ mb: 4, p: 2, bgcolor: '#f5f5f5', borderRadius: 1 }}>
          <Typography variant="h6" sx={{ mb: 1, fontWeight: 600 }}>
            Applicant Information
          </Typography>
          {applicationInfo.applicantName && (
            <Typography variant="body2">
              <strong>Name:</strong> {applicationInfo.applicantName}
            </Typography>
          )}
          {applicationInfo.applicantEmail && (
            <Typography variant="body2">
              <strong>Email:</strong> {applicationInfo.applicantEmail}
            </Typography>
          )}
        </Box>
      )}

      {/* Form Sections */}
      <Box sx={{ mb: 4 }}>
        {formDefinition.sections.map(section => renderSection(section))}
      </Box>

      {/* Terms and Conditions */}
      {formDefinition.termsAndConditions && (
        <Box sx={{ mt: 6, pt: 3, borderTop: '2px solid #e0e0e0' }}>
          <Typography variant="h6" sx={{ mb: 2, fontWeight: 700 }}>
            {formDefinition.termsAndConditions.title || 'Terms and Conditions'}
          </Typography>
          <Paper 
            elevation={0} 
            sx={{ 
              p: 3, 
              bgcolor: '#f9f9f9', 
              border: '1px solid #e0e0e0',
              whiteSpace: 'pre-wrap',
              fontFamily: 'monospace',
              fontSize: '0.875rem',
              lineHeight: 1.6
            }}
          >
            {formDefinition.termsAndConditions.content}
          </Paper>
          {formDefinition.termsAndConditions.agreementText && (
            <Typography variant="body2" sx={{ mt: 2, fontStyle: 'italic' }}>
              ✓ {formDefinition.termsAndConditions.agreementText}
            </Typography>
          )}
        </Box>
      )}

      {/* Footer */}
      <Box sx={{ mt: 6, pt: 3, borderTop: '2px solid #e0e0e0', textAlign: 'center' }}>
        <Typography variant="caption" color="text.secondary">
          This is an automated document generated from your application form.
        </Typography>
        <Typography variant="caption" color="text.secondary" display="block">
          Generated on {format(new Date(), 'dd MMM yyyy, HH:mm')}
        </Typography>
      </Box>
    </Box>
  );
}

