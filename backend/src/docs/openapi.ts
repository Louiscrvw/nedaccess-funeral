/**
 * Complete OpenAPI 3.0 Specification for NedAccess API
 * 
 * This specification documents all endpoints in the NedAccess API.
 * Accessible at /docs in development mode.
 */

const openapi: any = {
  openapi: '3.0.3',
  info: {
    title: 'NedAccess API',
    description: 'Complete API documentation for NedAccess platform',
    version: '1.0.0',
    contact: {
      name: 'API Support',
    },
  },
  servers: [
    { url: 'http://localhost:3000', description: 'Development server' },
    { url: 'https://api.nedaccess.com', description: 'Production server' },
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'JWT access token in Authorization header',
      },
      cookieAuth: {
        type: 'apiKey',
        in: 'cookie',
        name: 'accessToken',
        description: 'Access token stored in HTTP-only cookie',
      },
      apiKeyAuth: {
        type: 'apiKey',
        in: 'header',
        name: 'X-API-Key',
        description: 'API key for integration access',
      },
    },
    schemas: {
      Error: {
        type: 'object',
        properties: {
          error: { type: 'string', description: 'Error code' },
          message: { type: 'string', description: 'Human-readable error message' },
          details: { type: 'object', description: 'Additional error details (development only)' },
          timestamp: { type: 'string', format: 'date-time' },
        },
        required: ['error'],
      },
      ValidationError: {
        type: 'object',
        properties: {
          error: { type: 'string', example: 'validation_failed' },
          details: { type: 'object', description: 'Zod validation errors' },
        },
      },
      User: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          email: { type: 'string', format: 'email' },
          username: { type: 'string' },
          roles: { type: 'array', items: { type: 'string' } },
          cellPhone: { type: 'string', nullable: true },
          emailVerifiedAt: { type: 'string', format: 'date-time', nullable: true },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      Application: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          productId: { type: 'integer' },
          status: { type: 'string', enum: ['DRAFT', 'SUBMITTED', 'APPROVED', 'CREDIT_DECLINED', 'CANCELLED'] },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
      KycSession: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          sessionId: { type: 'string' },
          status: { type: 'string', enum: ['CREATED', 'PENDING', 'PROCESSING', 'PASSED', 'FAILED', 'REJECTED'] },
          documentType: { type: 'string' },
          expiresAt: { type: 'string', format: 'date-time', nullable: true },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      PaginatedResponse: {
        type: 'object',
        properties: {
          items: { type: 'array' },
          page: { type: 'integer' },
          size: { type: 'integer' },
          total: { type: 'integer' },
          hasNext: { type: 'boolean' },
        },
      },
    },
  },
  tags: [
    { name: 'Authentication', description: 'User authentication and authorization' },
    { name: 'Profile', description: 'User profile management' },
    { name: 'Forms', description: 'Form definitions and schemas' },
    { name: 'Applications', description: 'Application management' },
    { name: 'KYC', description: 'Know Your Customer verification' },
    { name: 'Documents', description: 'Document upload and management' },
    { name: 'Agents', description: 'Agent operations' },
    { name: 'Admin', description: 'Administrative operations' },
    { name: 'Integrations', description: 'Integration API endpoints' },
    { name: 'Notifications', description: 'Notification management' },
    { name: 'System', description: 'System health and utilities' },
  ],
  paths: {
    // ============================================================================
    // Authentication Endpoints
    // ============================================================================
    '/auth/register': {
      post: {
        tags: ['Authentication'],
        summary: 'Register a new user',
        description: 'Creates a new user account. Email verification required for non-agent users.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'password'],
                properties: {
                  email: { type: 'string', format: 'email' },
                  username: { type: 'string', minLength: 3, maxLength: 80 },
                  password: { type: 'string', minLength: 8 },
                  cellPhone: { type: 'string' },
                  role: { type: 'string', enum: ['user', 'agent', 'admin', 'ops'], default: 'user' },
                  adminToken: { type: 'string', description: 'Required for admin/agent registration' },
                },
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'User created successfully',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    id: { type: 'integer' },
                    email: { type: 'string' },
                    roles: { type: 'array', items: { type: 'string' } },
                    message: { type: 'string' },
                  },
                },
              },
            },
          },
          '400': { description: 'Invalid input', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
          '409': { description: 'Email already in use', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        },
      },
    },
    '/auth/login': {
      post: {
        tags: ['Authentication'],
        summary: 'Login and get access token',
        description: 'Authenticates user and returns JWT tokens. Sets refresh token cookie.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'password'],
                properties: {
                  email: { type: 'string', format: 'email' },
                  password: { type: 'string' },
                  authSource: { type: 'string', enum: ['local', 'paytoday'], default: 'local' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Login successful',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    accessToken: { type: 'string' },
                    user: { $ref: '#/components/schemas/User' },
                  },
                },
              },
            },
          },
          '401': { description: 'Invalid credentials', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        },
      },
    },
    '/auth/refresh': {
      post: {
        tags: ['Authentication'],
        summary: 'Refresh access token',
        description: 'Uses refresh token cookie to get a new access token',
        responses: {
          '200': {
            description: 'Token refreshed',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    accessToken: { type: 'string' },
                  },
                },
              },
            },
          },
          '401': { description: 'Invalid or expired refresh token', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        },
      },
    },
    '/auth/logout': {
      post: {
        tags: ['Authentication'],
        summary: 'Logout user',
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        responses: {
          '200': { description: 'Logged out successfully' },
        },
      },
    },
    '/auth/verify-email': {
      post: {
        tags: ['Authentication'],
        summary: 'Verify email address',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['token'],
                properties: {
                  token: { type: 'string' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Email verified' },
          '400': { description: 'Invalid or expired token', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        },
      },
    },
    '/auth/password/reset/request': {
      post: {
        tags: ['Authentication'],
        summary: 'Request password reset',
        description: 'Sends password reset email to user',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email'],
                properties: {
                  email: { type: 'string', format: 'email' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Password reset email sent (if account exists)' },
        },
      },
    },
    '/auth/password/reset': {
      post: {
        tags: ['Authentication'],
        summary: 'Reset password with token',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['token', 'newPassword'],
                properties: {
                  token: { type: 'string' },
                  newPassword: { type: 'string', minLength: 8 },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Password reset successful' },
          '400': { description: 'Invalid or expired token', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        },
      },
    },
    '/auth/password/change': {
      post: {
        tags: ['Authentication'],
        summary: 'Change password (authenticated)',
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['currentPassword', 'newPassword'],
                properties: {
                  currentPassword: { type: 'string' },
                  newPassword: { type: 'string', minLength: 8 },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Password changed successfully' },
          '401': { description: 'Invalid current password', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        },
      },
    },

    // ============================================================================
    // Profile Endpoints
    // ============================================================================
    '/profile': {
      get: {
        tags: ['Profile'],
        summary: 'Get current user profile',
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        responses: {
          '200': {
            description: 'Profile data',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    email: { type: 'string' },
                    cellPhone: { type: 'string', nullable: true },
                    profile: { type: 'object', nullable: true },
                  },
                },
              },
            },
          },
        },
      },
      put: {
        tags: ['Profile'],
        summary: 'Update profile (legacy)',
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        requestBody: {
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  cellphone_number: { type: 'string' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Profile updated' },
        },
      },
    },
    '/profile/complete': {
      get: {
        tags: ['Profile'],
        summary: 'Get complete profile with normalized data',
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        responses: {
          '200': {
            description: 'Complete profile',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    identity: { type: 'object', nullable: true },
                    contact: { type: 'object', nullable: true },
                    address: { type: 'object', nullable: true },
                    employment: { type: 'object', nullable: true },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/profile/identity': {
      put: {
        tags: ['Profile'],
        summary: 'Update identity information',
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  firstName: { type: 'string' },
                  lastName: { type: 'string' },
                  idNumber: { type: 'string' },
                  dateOfBirth: { type: 'string', format: 'date' },
                  nationality: { type: 'string' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Identity updated' },
        },
      },
    },
    '/profile/contact': {
      put: {
        tags: ['Profile'],
        summary: 'Update contact details',
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  mobile: { type: 'string' },
                  email: { type: 'string', format: 'email' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Contact updated' },
        },
      },
    },
    '/profile/address': {
      put: {
        tags: ['Profile'],
        summary: 'Update address',
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  line1: { type: 'string' },
                  line2: { type: 'string' },
                  city: { type: 'string' },
                  state: { type: 'string' },
                  postalCode: { type: 'string' },
                  country: { type: 'string' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Address updated' },
        },
      },
    },
    '/profile/employment': {
      put: {
        tags: ['Profile'],
        summary: 'Update employment information',
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  employer: { type: 'string' },
                  jobTitle: { type: 'string' },
                  monthlyIncome: { type: 'number' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Employment updated' },
        },
      },
    },

    // ============================================================================
    // Forms Endpoints
    // ============================================================================
    '/forms/{productKey}': {
      get: {
        tags: ['Forms'],
        summary: 'Get form definition by product key',
        parameters: [
          { name: 'productKey', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'version', in: 'query', schema: { type: 'integer' } },
        ],
        responses: {
          '200': {
            description: 'Form definition',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  description: 'Form JSON schema',
                },
              },
            },
          },
          '404': { description: 'Form not found', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        },
      },
    },
    '/forms/by-application/{id}': {
      get: {
        tags: ['Forms'],
        summary: 'Get form filtered by application context',
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'integer' } },
        ],
        responses: {
          '200': { description: 'Filtered form definition' },
          '404': { description: 'Application or form not found', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        },
      },
    },
    '/forms/{productKey}/prefill': {
      get: {
        tags: ['Forms'],
        summary: 'Get prefilled data for a form',
        description: 'Returns prefilled data from user\'s KYC/profile without creating an application. Agents can specify clientId to prefill with client data.',
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        parameters: [
          { name: 'productKey', in: 'path', required: true, schema: { type: 'string' }, description: 'Product key (e.g., funeral_cover)' },
          { name: 'clientId', in: 'query', required: false, schema: { type: 'string' }, description: 'Client user ID (for agents only). If provided, returns client\'s data instead of logged-in user\'s data.' },
        ],
        responses: {
          '200': { 
            description: 'Prefilled data from KYC/profile',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    prefilled: {
                      type: 'object',
                      description: 'Key-value pairs of field paths and their prefilled values',
                      example: {
                        'personal_info.first_name': 'John',
                        'personal_info.last_name': 'Doe',
                        'personal_info.date_of_birth': '1990-01-01',
                        'contact_details.email': 'john@example.com',
                        'agent_info.agent_number': 'AG12345'
                      }
                    },
                    applied: {
                      type: 'array',
                      items: { type: 'string' },
                      description: 'List of field paths that were successfully prefilled',
                      example: ['personal_info.first_name', 'personal_info.last_name', 'personal_info.date_of_birth']
                    },
                    availableSources: {
                      type: 'array',
                      items: { type: 'string' },
                      description: 'Available data sources (for debugging)',
                      example: ['user', 'identities', 'contact_details', 'addresses', 'employment']
                    }
                  }
                }
              }
            }
          },
          '403': { 
            description: 'Forbidden - only agents can fetch client data',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } }
          },
          '404': { 
            description: 'Form not found or client not found',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } }
          },
        },
      },
    },

    // ============================================================================
    // Applications Endpoints
    // ============================================================================
    '/applications': {
      get: {
        tags: ['Applications'],
        summary: 'List applications',
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        parameters: [
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'size', in: 'query', schema: { type: 'integer', default: 25 } },
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['DRAFT', 'SUBMITTED'] } },
        ],
        responses: {
          '200': {
            description: 'Paginated applications',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/PaginatedResponse' },
              },
            },
          },
        },
      },
      post: {
        tags: ['Applications'],
        summary: 'Create new application',
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['productId'],
                properties: {
                  productId: { type: 'integer' },
                },
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'Application created',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Application' },
              },
            },
          },
        },
      },
    },
    '/applications/{id}': {
      get: {
        tags: ['Applications'],
        summary: 'Get application details',
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'integer' } },
        ],
        responses: {
          '200': {
            description: 'Application data',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Application' },
              },
            },
          },
          '404': { description: 'Application not found', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        },
      },
    },
    '/applications/{id}/answers': {
      patch: {
        tags: ['Applications'],
        summary: 'Update application answers',
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'integer' } },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  answers: {
                    type: 'object',
                    description: 'Field key-value pairs',
                    additionalProperties: true,
                  },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Answers updated',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    answersSaved: { type: 'integer' },
                    fieldsUpdated: { type: 'array', items: { type: 'string' } },
                  },
                },
              },
            },
          },
          '400': { description: 'Validation failed', content: { 'application/json': { schema: { $ref: '#/components/schemas/ValidationError' } } } },
        },
      },
    },
    '/applications/{id}/section/{sectionKey}': {
      put: {
        tags: ['Applications'],
        summary: 'Update application section',
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'sectionKey', in: 'path', required: true, schema: { type: 'string' } },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  data: { type: 'object', description: 'Section data', additionalProperties: true },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Section updated' },
        },
      },
    },
    '/applications/{id}/submit': {
      post: {
        tags: ['Applications'],
        summary: 'Submit application',
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'force', in: 'query', schema: { type: 'boolean', default: false } },
        ],
        responses: {
          '200': {
            description: 'Application submitted',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    status: { type: 'string', example: 'SUBMITTED' },
                    snapshot: { type: 'object' },
                  },
                },
              },
            },
          },
          '422': { description: 'Validation failed', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        },
      },
    },
    '/applications/{id}/cancel': {
      post: {
        tags: ['Applications'],
        summary: 'Cancel application',
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'integer' } },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['reason'],
                properties: {
                  reason: { type: 'string', minLength: 5, maxLength: 500 },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Application cancelled' },
        },
      },
    },
    '/applications/{id}/prefill': {
      post: {
        tags: ['Applications'],
        summary: 'Prefill application from KYC data',
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'integer' } },
        ],
        responses: {
          '200': {
            description: 'Prefill completed',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    prefilled: { type: 'array', items: { type: 'string' } },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/applications/{id}/payslip/analyze': {
      post: {
        tags: ['Applications'],
        summary: 'Analyze payslip document',
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'integer' } },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['applicationDocumentId'],
                properties: {
                  applicationDocumentId: { type: 'integer' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Extracted fields',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    fields: { type: 'object', additionalProperties: true },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/applications/{id}/bank-statement/analyze': {
      post: {
        tags: ['Applications'],
        summary: 'Analyze bank statement document',
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'integer' } },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['applicationDocumentId'],
                properties: {
                  applicationDocumentId: { type: 'integer' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Extracted fields' },
        },
      },
    },
    '/applications/{id}/address-proof/analyze': {
      post: {
        tags: ['Applications'],
        summary: 'Analyze proof of address document',
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'integer' } },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['applicationDocumentId'],
                properties: {
                  applicationDocumentId: { type: 'integer' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Extracted fields' },
        },
      },
    },

    // ============================================================================
    // KYC Endpoints
    // ============================================================================
    '/kyc/sessions': {
      post: {
        tags: ['KYC'],
        summary: 'Create KYC session',
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  applicationId: { type: 'integer' },
                  documentType: { type: 'string' },
                },
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'Session created',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/KycSession' },
              },
            },
          },
        },
      },
    },
    '/kyc/sessions/current': {
      get: {
        tags: ['KYC'],
        summary: 'Get current active KYC session',
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        responses: {
          '200': {
            description: 'Active session',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/KycSession' },
              },
            },
          },
          '404': { description: 'No active session', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        },
      },
    },
    '/kyc/sessions/{id}': {
      get: {
        tags: ['KYC'],
        summary: 'Get KYC session details',
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'integer' } },
        ],
        responses: {
          '200': {
            description: 'Session details',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/KycSession' },
              },
            },
          },
        },
      },
    },
    '/kyc/sessions/{id}/attach': {
      post: {
        tags: ['KYC'],
        summary: 'Attach document to KYC session',
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'integer' } },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['role', 'kycDocumentId'],
                properties: {
                  role: { type: 'string', enum: ['selfie', 'id_front', 'id_back', 'id_hold', 'passport'] },
                  kycDocumentId: { type: 'integer' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Document attached' },
        },
      },
    },
    '/kyc/sessions/{id}/run': {
      post: {
        tags: ['KYC'],
        summary: 'Run KYC verification',
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'integer' } },
        ],
        responses: {
          '200': {
            description: 'Verification result',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    status: { type: 'string' },
                    result: { type: 'object' },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/kyc/sessions/{id}/result': {
      get: {
        tags: ['KYC'],
        summary: 'Get KYC verification result',
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'integer' } },
        ],
        responses: {
          '200': {
            description: 'KYC result',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    status: { type: 'string' },
                    passed: { type: 'boolean' },
                    data: { type: 'object' },
                  },
                },
              },
            },
          },
        },
      },
    },

    // ============================================================================
    // System Endpoints
    // ============================================================================
    '/healthz': {
      get: {
        tags: ['System'],
        summary: 'Health check',
        description: 'Simple liveness check',
        responses: {
          '200': {
            description: 'Service is healthy',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    status: { type: 'string', example: 'ok' },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/healthz/detailed': {
      get: {
        tags: ['System'],
        summary: 'Detailed health check',
        description: 'Comprehensive health check including database, Redis, storage, and AWS services',
        responses: {
          '200': {
            description: 'All services healthy',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    status: { type: 'string', enum: ['ok', 'degraded', 'error'] },
                    checks: { type: 'object' },
                    timestamp: { type: 'string', format: 'date-time' },
                  },
                },
              },
            },
          },
          '503': { description: 'Service degraded', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        },
      },
    },
    '/readyz': {
      get: {
        tags: ['System'],
        summary: 'Readiness check',
        description: 'Verifies database and critical dependencies are ready',
        responses: {
          '200': {
            description: 'Service is ready',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ready: { type: 'boolean' },
                    checks: { type: 'object' },
                  },
                },
              },
            },
          },
          '503': { description: 'Service not ready', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        },
      },
    },
    '/lookups/{category}': {
      get: {
        tags: ['System'],
        summary: 'Get lookup values by category',
        parameters: [
          { name: 'category', in: 'path', required: true, schema: { type: 'string' } },
        ],
        responses: {
          '200': {
            description: 'Lookup values',
            content: {
              'application/json': {
                schema: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      value: { type: 'string' },
                      label: { type: 'string' },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },

    // ============================================================================
    // Additional endpoints (keeping existing ones)
    // ============================================================================
    '/admin/applications/submitted': {
      get: {
        tags: ['Admin'],
        summary: 'List submitted applications (admin)',
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        responses: {
          '200': { description: 'List of submitted applications' },
        },
      },
    },
    '/admin/applications/{id}/full': {
      get: {
        tags: ['Admin'],
        summary: 'Full application view (admin)',
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'integer' } },
        ],
        responses: {
          '200': { description: 'Full application data' },
        },
      },
    },
    '/admin/applications/{id}/download/package': {
      get: {
        tags: ['Admin'],
        summary: 'Download application package (CSV + documents ZIP)',
        description: 'Download a ZIP package containing the application CSV and all supporting documents. Only available for SUBMITTED applications. Accessible by admin and ops roles.',
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        parameters: [
          { 
            name: 'id', 
            in: 'path', 
            required: true, 
            schema: { type: 'integer' },
            description: 'Application ID'
          },
        ],
        responses: {
          '200': {
            description: 'ZIP file download',
            content: {
              'application/zip': {
                schema: {
                  type: 'string',
                  format: 'binary'
                }
              }
            },
            headers: {
              'Content-Disposition': {
                schema: { type: 'string' },
                description: 'attachment; filename="application_{id}_package.zip"'
              },
              'Content-Length': {
                schema: { type: 'integer' },
                description: 'Size of the ZIP file in bytes'
              }
            }
          },
          '400': {
            description: 'Application not SUBMITTED',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    error: { type: 'string', example: 'application_not_submitted' },
                    message: { type: 'string', example: 'Application must be SUBMITTED to download package. Current status: DRAFT' }
                  }
                }
              }
            }
          },
          '404': {
            description: 'Application not found',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Error' }
              }
            }
          },
          '500': {
            description: 'Generation failed',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    error: { type: 'string', example: 'generation_failed' },
                    message: { type: 'string' }
                  }
                }
              }
            }
          }
        },
      },
    },
    '/admin/notifications': {
      get: {
        tags: ['Admin'],
        summary: 'List notifications (admin)',
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        responses: {
          '200': { description: 'List of notifications' },
        },
      },
      post: {
        tags: ['Admin'],
        summary: 'Create notification (admin)',
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        responses: {
          '201': { description: 'Notification created' },
        },
      },
    },
    '/notifications': {
      get: {
        tags: ['Notifications'],
        summary: 'List my notifications',
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        responses: {
          '200': { description: 'User notifications' },
        },
      },
    },
  },
};

export default openapi;
