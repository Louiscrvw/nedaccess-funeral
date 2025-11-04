# NedAccess Frontend Application - Consolidated Documentation

## Overview

This document consolidates all valid documentation from the NedAccess frontend project, providing a comprehensive guide for developers, maintainers, and stakeholders.

---

## Table of Contents

1. [Project Overview](#project-overview)
2. [Architecture & Technology Stack](#architecture--technology-stack)
3. [Authentication & Authorization](#authentication--authorization)
4. [KYC (Know Your Customer) Implementation](#kyc-know-your-customer-implementation)
5. [Application Management](#application-management)
6. [Admin Features](#admin-features)
7. [API Integration](#api-integration)
8. [Deployment & Infrastructure](#deployment--infrastructure)
9. [Error Handling & Debugging](#error-handling--debugging)
10. [Testing & Quality Assurance](#testing--quality-assurance)
11. [Security Considerations](#security-considerations)
12. [Performance & Optimization](#performance--optimization)
13. [Troubleshooting Guide](#troubleshooting-guide)

---

## Project Overview

### Application Purpose
NedAccess is a comprehensive financial services platform that enables users to:
- Complete KYC (Know Your Customer) verification
- Apply for financial products
- Manage applications through an agent portal
- Administer the system through admin interfaces

### Key Features
- **User Authentication**: Cookie-based auth with CSRF protection
- **KYC Verification**: Document upload, liveness checks, and identity verification
- **Application Management**: Multi-step application forms with document uploads
- **Agent Portal**: Streamlined application creation for agents
- **Admin Dashboard**: Comprehensive system administration
- **Real-time Processing**: OCR analysis, document validation, and status tracking

### Technology Stack
- **Frontend**: React 18, TypeScript, Vite
- **UI Framework**: Material-UI (MUI) v5
- **State Management**: TanStack Query (React Query)
- **Routing**: React Router DOM v6
- **Form Handling**: React Hook Form with Zod validation
- **Build Tool**: Vite with TypeScript
- **Package Manager**: Yarn (Berry) via Corepack
- **Deployment**: Nginx reverse proxy with SSL

---

## Architecture & Technology Stack

### Frontend Architecture

#### Core Technologies
```typescript
// Package.json dependencies
{
  "react": "^18.2.0",
  "react-dom": "^18.2.0",
  "typescript": "^5.0.0",
  "vite": "^5.0.0",
  "@mui/material": "^5.14.0",
  "@tanstack/react-query": "^5.0.0",
  "react-router-dom": "^6.8.0",
  "react-hook-form": "^7.45.0",
  "zod": "^3.22.0"
}
```

#### Project Structure
```
src/
├── app/                    # App configuration and routing
├── components/            # Reusable UI components
│   ├── admin/            # Admin-specific components
│   ├── kyc/              # KYC flow components
│   └── landing/          # Landing page components
├── contexts/             # React contexts
├── hooks/                # Custom React hooks
├── lib/                  # Utility libraries
├── pages/                # Page components
└── theme.ts              # MUI theme configuration
```

#### Key Architectural Patterns
- **Component Composition**: Reusable components with clear interfaces
- **Custom Hooks**: Business logic abstraction (useKycSession, useApiWithLoading)
- **Context Providers**: Global state management (LoadingContext)
- **Error Boundaries**: Graceful error handling with RouteError component
- **Responsive Design**: Mobile-first approach with MUI breakpoints

### Backend Integration

#### API Communication
```typescript
// Base API configuration
export const api = axios.create({
  baseURL: process.env.VITE_API_BASE_URL || 'http://localhost:3000/api',
  withCredentials: true, // For cookie-based auth
  timeout: 30000,
});
```

#### Authentication Flow
1. **Login**: `POST /auth/login` → Sets httpOnly cookie + CSRF token
2. **CSRF Protection**: Automatic token detection and header injection
3. **Session Management**: Persistent authentication state
4. **Logout**: `POST /auth/logout` → Clears cookies

---

## Authentication & Authorization

### Authentication System

#### Cookie-Based Authentication
```typescript
// Login request
const loginResponse = await api.post('/auth/login', {
  email: 'user@example.com',
  password: 'password',
  authSource: 'local' // or 'paytoday'
});

// Automatic cookie handling
// - accessToken: httpOnly cookie for API requests
// - XSRF-TOKEN: Non-httpOnly cookie for CSRF protection
```

#### CSRF Protection
```typescript
// Automatic CSRF token handling
const csrfToken = document.cookie
  .split('; ')
  .find(row => row.startsWith('XSRF-TOKEN='))
  ?.split('=')[1];

// Added to all state-changing requests
headers: {
  'X-CSRF-Token': csrfToken
}
```

#### Role-Based Access Control
- **User**: Standard application access
- **Agent**: Enhanced application creation tools
- **Admin**: Full system administration
- **Ops**: Operational management features

### Authorization Guards

#### Route Protection
```typescript
// Route-level protection
<Route path="/kyc" element={
  <RequireAuth>
    <RequireUser>
      <ProtectedLayout>
        <KycPage />
      </ProtectedLayout>
    </RequireUser>
  </RequireAuth>
} />
```

#### Component-Level Protection
```typescript
// Admin-only components
const AdminOnlyComponent = () => {
  const { user } = useAuth();
  
  if (!user?.roles?.includes('admin')) {
    return <AccessDenied />;
  }
  
  return <AdminContent />;
};
```

---

## KYC (Know Your Customer) Implementation

### KYC Flow Overview

#### User-Scoped KYC
KYC verification is **user-scoped**, not application-scoped. Users complete KYC once and can use it for multiple applications.

#### Document Types
- **Selfie**: User's face photo
- **ID Front**: Front side of identity document
- **ID Back**: Back side of identity document
- **Selfie with ID**: User holding their ID document

#### KYC Process Flow
1. **Document Upload**: Upload files via `POST /uploads`
2. **Document Registration**: Register with KYC session via `POST /kyc/documents`
3. **Session Creation**: Create KYC session via `POST /kyc/sessions`
4. **Document Attachment**: Attach documents to session via `POST /kyc/sessions/:id/attach`
5. **Verification**: Run verification via `POST /kyc/sessions/:id/run`
6. **Results**: Get results via `GET /kyc/sessions/:id/result`

### KYC Implementation Details

#### Document Upload Flow
```typescript
// Upload document
const uploadResponse = await api.post('/uploads', formData, {
  headers: { 'Content-Type': 'multipart/form-data' }
});

// Register with KYC
const registerResponse = await api.post('/kyc/documents', {
  docKey: 'kyc_selfie',
  tempId: uploadResponse.data.tempId,
  capture: {
    live: true,
    cameraFacing: 'user',
    device: 'webcam'
  }
});
```

#### Liveness Detection
```typescript
// AWS Face Liveness integration
const livenessService = new LivelinessService();

// Start liveness session
const sessionData = await livenessService.startSession();

// Perform liveness check
const result = await livenessService.performLivelinessCheck(
  videoElement,
  (status, confidence) => {
    console.log(`Status: ${status}, Confidence: ${confidence}%`);
  }
);
```

#### Document Validation
```typescript
// Backend validation results
interface ValidationResult {
  documentType: 'ID_CARD' | 'PASSPORT' | 'UNKNOWN';
  confidence: number;
  isValid: boolean;
  errors: string[];
  warnings: string[];
  hints: string[];
  extractedFields: Record<string, any>;
}
```

### KYC Error Handling

#### Common Error Scenarios
1. **AWS Credentials Missing**: Backend configuration issue
2. **Document Quality Poor**: Low confidence, missing fields
3. **Liveness Check Failed**: User not detected as live
4. **Session Expired**: KYC session timeout

#### Error Response Format
```typescript
interface KycError {
  error: 'document_validation_failed' | 'liveness_failed' | 'session_expired';
  details: {
    [documentType: string]: {
      documentType: string;
      confidence: number;
      isValid: boolean;
      errors: string[];
      warnings: string[];
      hints: string[];
      extractedFields: Record<string, any>;
    };
  };
}
```

---

## Application Management

### Application Lifecycle

#### Application States
- **DRAFT**: Incomplete application
- **SUBMITTED**: Submitted for review
- **APPROVED**: Approved by admin
- **REJECTED**: Rejected by admin
- **COMPLETED**: Fully processed

#### Application Flow
1. **Product Selection**: Choose from available products
2. **Form Completion**: Fill out application form
3. **Document Upload**: Upload required documents
4. **Document Analysis**: OCR and validation
5. **Submission**: Submit for review
6. **Review Process**: Admin review and decision

### Application Components

#### Form Handling
```typescript
// Dynamic form rendering
const FormRenderer = ({ formSchema, onSubmit }) => {
  const form = useForm({
    resolver: zodResolver(buildFormSchema(formSchema)),
    defaultValues: getDefaultValues(formSchema)
  });

  return (
    <form onSubmit={form.handleSubmit(onSubmit)}>
      {formSchema.sections.map(section => (
        <FormSection key={section.key} section={section} form={form} />
      ))}
    </form>
  );
};
```

#### Document Upload
```typescript
// Document upload with progress
const uploadDocument = async (file: File, docKey: string) => {
  const formData = new FormData();
  formData.append('file', file);
  
  const response = await api.post('/uploads', formData, {
    onUploadProgress: (progressEvent) => {
      const progress = Math.round(
        (progressEvent.loaded * 100) / progressEvent.total
      );
      setUploadProgress(progress);
    }
  });
  
  return response.data;
};
```

#### OCR Analysis
```typescript
// Document analysis
const analyzeDocument = async (applicationId: number, docType: string) => {
  const response = await api.post(`/applications/${applicationId}/${docType}/analyze`);
  
  return {
    extracted: response.data.extracted,
    confidence: response.data.confidence,
    mode: response.data.mode // 'queries' or 'regex'
  };
};
```

---

## Admin Features

### Admin Dashboard

#### Key Admin Features
- **Application Management**: View, review, and manage applications
- **User Management**: User accounts and permissions
- **System Configuration**: Settings and configurations
- **Reports**: Performance and analytics
- **Document Management**: Secure document access

#### Admin Layout
```typescript
// Admin layout with sidebar navigation
const AdminLayout = ({ children }) => (
  <Box sx={{ display: 'flex', flexDirection: { xs: 'column', md: 'row' } }}>
    <Paper sx={{ flexBasis: '280px', flexShrink: 0 }}>
      <AdminSidebar />
    </Paper>
    <Box sx={{ flex: 1, minWidth: 0, overflow: 'auto' }}>
      {children}
    </Box>
  </Box>
);
```

### Admin API Endpoints

#### Application Management
```typescript
// Get submitted applications
GET /admin/applications/submitted

// Get full application details
GET /admin/applications/:id/full

// Update application status
PATCH /admin/applications/:id/status
```

#### Document Access
```typescript
// Issue secure download token
POST /admin/downloads/application-document
POST /admin/downloads/kyc-document

// Download with token
GET /downloads/:token
```

#### System Reports
```typescript
// Performance reports
GET /admin/reports/perf

// Time-on-task reports
GET /admin/reports/time-on-task
```

---

## API Integration

### API Client Configuration

#### Base Configuration
```typescript
// API client setup
export const api = axios.create({
  baseURL: process.env.VITE_API_BASE_URL || 'http://localhost:3000/api',
  withCredentials: true,
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
  },
});
```

#### Request/Response Interceptors
```typescript
// Request interceptor for CSRF tokens
api.interceptors.request.use((config) => {
  const csrfToken = getCsrfToken();
  if (csrfToken && ['post', 'put', 'delete', 'patch'].includes(config.method)) {
    config.headers['X-CSRF-Token'] = csrfToken;
  }
  return config;
});

// Response interceptor for error handling
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      // Handle authentication errors
      handleAuthError(error);
    }
    return Promise.reject(error);
  }
);
```

### API Endpoints

#### Authentication
```typescript
// Login
POST /auth/login
Body: { email, password, authSource }

// Logout
POST /auth/logout

// CSRF token
GET /auth/csrf-token
```

#### KYC
```typescript
// KYC status
GET /kyc/status

// Create KYC session
POST /kyc/sessions

// Upload documents
POST /kyc/documents

// Attach documents
POST /kyc/sessions/:id/attach

// Run verification
POST /kyc/sessions/:id/run

// Get results
GET /kyc/sessions/:id/result
```

#### Applications
```typescript
// Get applications
GET /applications

// Get drafts
GET /applications/drafts

// Create application
POST /applications

// Update answers
PATCH /applications/:id/answers

// Submit application
POST /applications/:id/submit
```

#### Documents
```typescript
// Upload file
POST /uploads

// Get presigned URL
POST /uploads/presign

// Analyze document
POST /applications/:id/:docType/analyze
```

---

## Deployment & Infrastructure

### Deployment Process

#### Build Configuration
```typescript
// vite.config.ts
export default defineConfig({
  plugins: [react()],
  server: {
    port: 3000,
    proxy: {
      '/api': 'http://localhost:4001'
    }
  },
  build: {
    sourcemap: true,
    outDir: 'dist',
    assetsDir: 'assets'
  }
});
```

#### Deployment Script
```powershell
# deploy-staging-simple.ps1
$buildDir = "dist"
$remoteHost = "nedaccess.today-ww.net"
$docRoot = "/var/www/nedaccess.today-ww.net"

# Build application
yarn build

# Create deployment package
tar -czf build.tgz -C $buildDir .

# Upload to server
scp build.tgz $remoteHost:/tmp/

# Deploy on server
ssh $remoteHost "cd $docRoot && tar -xzf /tmp/build.tgz && sudo systemctl reload nginx"
```

### Nginx Configuration

#### Frontend Configuration
```nginx
# nginx-frontend.conf
server {
    listen 443 ssl;
    server_name nedaccess.today-ww.net;
    
    root /var/www/nedaccess.today-ww.net/dist;
    index index.html;
    
    # SSL configuration
    ssl_certificate /path/to/cert.pem;
    ssl_certificate_key /path/to/key.pem;
    
    # Frontend routes
    location / {
        try_files $uri $uri/ /index.html;
    }
    
    # API proxy
    location /api/ {
        proxy_pass http://localhost:4001/;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
    
    # Static assets
    location /assets/ {
        expires 1y;
        add_header Cache-Control "public, immutable";
    }
}
```

### Environment Configuration

#### Environment Variables
```bash
# Frontend (.env)
VITE_API_BASE_URL=https://nedaccess.today-ww.net/api
VITE_APP_NAME=NedAccess
VITE_APP_VERSION=1.0.0

# Backend (.env)
AWS_ACCESS_KEY_ID=your_access_key
AWS_SECRET_ACCESS_KEY=your_secret_key
AWS_REGION=us-east-1
LIVENESS_S3_BUCKET=your-bucket-name
LIVENESS_STS_ROLE_ARN=arn:aws:iam::account:role/liveliness-role
LIVENESS_CREDS_TTL_MIN=15
LIVENESS_PASS_THRESHOLD=80
```

---

## Error Handling & Debugging

### Error Handling Strategy

#### Error Boundaries
```typescript
// Route-level error boundary
const RouteError = () => {
  const error = useRouteError();
  
  return (
    <Container maxWidth="sm" sx={{ mt: 4 }}>
      <Paper elevation={3} sx={{ p: 4, textAlign: 'center' }}>
        <Typography variant="h5" color="error" gutterBottom>
          Unexpected Application Error!
        </Typography>
        <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
          Something went wrong. Please try refreshing the page.
        </Typography>
        <Button variant="contained" color="primary" onClick={() => window.location.reload()}>
          Refresh Page
        </Button>
      </Paper>
    </Container>
  );
};
```

#### Global Error Handling
```typescript
// Global error handler
const handleGlobalError = (error: Error, errorInfo: ErrorInfo) => {
  console.error('Global Error:', error);
  console.error('Error Info:', errorInfo);
  
  // Log to external service
  logErrorToService(error, errorInfo);
  
  // Show user-friendly message
  showErrorToast('An unexpected error occurred. Please try again.');
};
```

### Debugging Tools

#### CSRF Debugging
```typescript
// CSRF diagnostic function
const diagnoseCsrf = () => {
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('🔍 CSRF DIAGNOSTIC REPORT');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  
  // Check cookies
  const cookies = document.cookie.split(';').map(c => c.trim());
  console.log('📋 ALL COOKIES:', cookies);
  
  // Check CSRF token
  const csrfToken = getCsrfToken();
  console.log('🔐 CSRF TOKEN:', csrfToken ? 'Found' : 'Missing');
  
  // Check localStorage
  const authToken = localStorage.getItem('accessToken');
  console.log('💾 AUTH TOKEN:', authToken ? 'Exists' : 'Missing');
};
```

#### API Debugging
```typescript
// API request/response logging
const logApiRequest = (config: AxiosRequestConfig) => {
  console.log(`[API] Request: ${config.method?.toUpperCase()} ${config.url}`, {
    headers: config.headers,
    data: config.data
  });
};

const logApiResponse = (response: AxiosResponse) => {
  console.log(`[API] Response: ${response.config.method?.toUpperCase()} ${response.config.url}`, {
    status: response.status,
    data: response.data
  });
};
```

### Common Error Scenarios

#### Authentication Errors
- **401 Unauthorized**: Invalid or expired session
- **403 Forbidden**: Insufficient permissions
- **CSRF Token Invalid**: Missing or invalid CSRF token

#### KYC Errors
- **Document Validation Failed**: Poor document quality or AWS credentials missing
- **Liveness Check Failed**: User not detected as live
- **Session Expired**: KYC session timeout

#### Network Errors
- **Timeout**: Request took too long
- **Network Error**: Connection issues
- **Server Error**: Backend service unavailable

---

## Testing & Quality Assurance

### Testing Strategy

#### Unit Testing
```typescript
// Component testing
import { render, screen } from '@testing-library/react';
import { KycFlow } from '../KycFlow';

describe('KycFlow', () => {
  test('renders KYC flow steps', () => {
    render(<KycFlow />);
    expect(screen.getByText('Verify with National ID')).toBeInTheDocument();
  });
});
```

#### Integration Testing
```typescript
// API integration testing
import { api } from '../lib/api';

describe('KYC API', () => {
  test('creates KYC session', async () => {
    const response = await api.post('/kyc/sessions');
    expect(response.status).toBe(200);
    expect(response.data).toHaveProperty('id');
  });
});
```

#### End-to-End Testing
```typescript
// E2E testing with Playwright
import { test, expect } from '@playwright/test';

test('complete KYC flow', async ({ page }) => {
  await page.goto('/kyc');
  await page.click('text=Verify with National ID');
  await page.click('text=Continue');
  // ... complete flow
  await expect(page.locator('text=Verification Complete')).toBeVisible();
});
```

### Quality Assurance Checklist

#### Pre-Deployment Checklist
- [ ] All tests passing
- [ ] No console errors
- [ ] Responsive design verified
- [ ] Accessibility compliance
- [ ] Performance metrics acceptable
- [ ] Security vulnerabilities addressed

#### Post-Deployment Checklist
- [ ] Application loads correctly
- [ ] Authentication works
- [ ] KYC flow functional
- [ ] Document uploads working
- [ ] Admin features accessible
- [ ] Error handling working

---

## Security Considerations

### Security Measures

#### Authentication Security
- **HttpOnly Cookies**: Prevents XSS attacks
- **CSRF Protection**: Prevents cross-site request forgery
- **Secure Cookies**: HTTPS-only in production
- **Session Timeout**: Automatic session expiration

#### Data Protection
- **Input Validation**: Zod schema validation
- **XSS Prevention**: React's built-in XSS protection
- **Content Security Policy**: Restricts resource loading
- **HTTPS Enforcement**: Secure communication

#### API Security
- **Rate Limiting**: Prevents abuse
- **Input Sanitization**: Prevents injection attacks
- **Error Handling**: No sensitive data in error messages
- **CORS Configuration**: Restricts cross-origin requests

### Security Best Practices

#### Frontend Security
```typescript
// Secure API calls
const secureApiCall = async (data: any) => {
  // Validate input
  const validatedData = schema.parse(data);
  
  // Sanitize data
  const sanitizedData = sanitizeInput(validatedData);
  
  // Make secure request
  return await api.post('/endpoint', sanitizedData);
};
```

#### Environment Security
```bash
# Never commit sensitive data
.env.local
.env.production
*.key
*.pem
```

---

## Performance & Optimization

### Performance Optimization

#### Code Splitting
```typescript
// Lazy loading components
const AdminDashboard = lazy(() => import('../pages/admin/AdminDashboard'));
const KycPage = lazy(() => import('../pages/KycPage'));

// Route-based code splitting
const routes = [
  {
    path: '/admin',
    element: <Suspense fallback={<Loading />}><AdminDashboard /></Suspense>
  }
];
```

#### Bundle Optimization
```typescript
// Vite configuration for optimization
export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom'],
          mui: ['@mui/material', '@mui/icons-material'],
          utils: ['axios', 'react-hook-form', 'zod']
        }
      }
    }
  }
});
```

#### Image Optimization
```typescript
// Optimized image loading
const OptimizedImage = ({ src, alt, ...props }) => (
  <img
    src={src}
    alt={alt}
    loading="lazy"
    decoding="async"
    {...props}
  />
);
```

### Performance Monitoring

#### Metrics Tracking
```typescript
// Performance monitoring
const trackPerformance = (metric: string, value: number) => {
  // Send to analytics service
  analytics.track('performance', { metric, value });
};

// Track page load time
useEffect(() => {
  const loadTime = performance.now();
  trackPerformance('page_load_time', loadTime);
}, []);
```

#### Bundle Analysis
```bash
# Analyze bundle size
yarn build --analyze

# Check for unused dependencies
yarn why package-name
```

---

## Troubleshooting Guide

### Common Issues & Solutions

#### Build Issues
```bash
# Clear cache and reinstall
rm -rf node_modules yarn.lock
yarn install

# Check TypeScript errors
yarn tsc --noEmit

# Verify Vite configuration
yarn vite --check
```

#### Runtime Issues
```typescript
// Check browser console for errors
console.log('Current state:', {
  user: user,
  session: session,
  error: error
});

// Verify API connectivity
const testApi = async () => {
  try {
    const response = await api.get('/health');
    console.log('API Status:', response.status);
  } catch (error) {
    console.error('API Error:', error);
  }
};
```

#### Deployment Issues
```bash
# Check Nginx configuration
sudo nginx -t

# Verify file permissions
ls -la /var/www/nedaccess.today-ww.net/

# Check Nginx logs
sudo tail -f /var/log/nginx/error.log
```

### Debugging Tools

#### Browser DevTools
- **Console**: Error logging and debugging
- **Network**: API request/response inspection
- **Application**: Cookie and storage inspection
- **Performance**: Performance profiling

#### Development Tools
```typescript
// Debug mode
const DEBUG = process.env.NODE_ENV === 'development';

if (DEBUG) {
  console.log('Debug info:', debugData);
  window.debugData = debugData;
}
```

---

## Conclusion

This consolidated documentation provides a comprehensive overview of the NedAccess frontend application. It covers all major aspects including architecture, implementation details, deployment procedures, and troubleshooting guides.

### Key Takeaways

1. **Modern React Architecture**: Built with React 18, TypeScript, and modern tooling
2. **Comprehensive KYC Flow**: Complete identity verification with AWS integration
3. **Robust Error Handling**: Multiple layers of error boundaries and user feedback
4. **Security-First Approach**: CSRF protection, secure authentication, and data validation
5. **Mobile-First Design**: Responsive design with MUI components
6. **Production-Ready**: Comprehensive deployment and monitoring setup

### Maintenance Notes

- **Regular Updates**: Keep dependencies updated for security and performance
- **Monitoring**: Monitor application performance and error rates
- **Testing**: Maintain comprehensive test coverage
- **Documentation**: Keep documentation updated with code changes
- **Security**: Regular security audits and vulnerability assessments

This documentation serves as a complete reference for developers, maintainers, and stakeholders working with the NedAccess frontend application.
