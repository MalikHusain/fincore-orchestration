export function buildOpenApiSpec(baseUrl: string) {
  return {
    openapi: '3.1.0',
    info: {
      title: 'FINCORE — Distributed Payment & Refund Orchestration API',
      version: '1.0.0',
      description:
        'Versioned REST API demonstrating idempotent payment orchestration, strict state machine transitions, double-entry financial ledger postings, webhook HMAC verification, and settlement reconciliation.',
    },
    servers: [
      {
        url: baseUrl.replace(/\/$/, ''),
        description: 'Active FINCORE Environment',
      },
    ],
    tags: [
      { name: 'Health', description: 'Platform and database health checks' },
      { name: 'Auth', description: 'Session authentication & RBAC identity' },
      { name: 'Payments', description: 'Idempotent payment creation, query & recovery' },
      { name: 'Refunds', description: 'Full & partial refund orchestration' },
      { name: 'Ledger', description: 'Immutable double-entry financial ledger' },
      { name: 'Webhooks', description: 'HMAC-signed events, outbox dispatch & replay' },
      { name: 'Reconciliation', description: 'Provider settlement matching & discrepancy resolution' },
      { name: 'Simulator', description: 'Controlled failure & concurrency simulation' },
    ],
    paths: {
      '/api/v1/health': {
        get: {
          tags: ['Health'],
          summary: 'Verify API, PostgreSQL, and ledger trial balance health',
          responses: {
            '200': { description: 'Healthy platform response' },
          },
        },
      },
      '/api/v1/auth/login': {
        post: {
          tags: ['Auth'],
          summary: 'Sign in with email and password to receive HTTP-only session cookie',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['email', 'password'],
                  properties: {
                    email: { type: 'string', example: 'admin@fincore.dev' },
                    password: { type: 'string', example: 'Admin@1234' },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Authenticated session details' },
            '401': { description: 'Invalid credentials' },
          },
        },
      },
      '/api/v1/payments': {
        get: {
          tags: ['Payments'],
          summary: 'List payments with search, status, method, and provider filters',
          parameters: [
            { name: 'q', in: 'query', schema: { type: 'string' } },
            { name: 'status', in: 'query', schema: { type: 'string' } },
            { name: 'method', in: 'query', schema: { type: 'string' } },
            { name: 'providerId', in: 'query', schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Paginated list of payments' } },
        },
        post: {
          tags: ['Payments'],
          summary: 'Initiate an idempotent payment in integer paise (INR)',
          parameters: [
            {
              name: 'Idempotency-Key',
              in: 'header',
              required: false,
              schema: { type: 'string' },
              description: 'Optional header alternative to body idempotencyKey',
            },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['customerId', 'providerId', 'amountPaise', 'paymentMethod', 'idempotencyKey'],
                  properties: {
                    customerId: { type: 'string', format: 'uuid' },
                    providerId: { type: 'string', enum: ['provider_alpha', 'provider_beta', 'provider_gamma'] },
                    amountPaise: { type: 'integer', minimum: 1, example: 150000 },
                    paymentMethod: { type: 'string', enum: ['UPI', 'CARD_SIM', 'NETBANKING_SIM', 'WALLET_SIM'] },
                    idempotencyKey: { type: 'string', example: 'idem_demo_001' },
                    description: { type: 'string', example: 'Order checkout simulation' },
                    simulationOverride: { type: 'string', enum: ['SUCCEEDED', 'FAILED', 'TIMEOUT', 'UNAVAILABLE'] },
                  },
                },
              },
            },
          },
          responses: {
            '201': { description: 'Payment created and processed' },
            '200': { description: 'Idempotent replay returning original payment' },
            '409': { description: 'Idempotency key conflict with different payload' },
          },
        },
      },
      '/api/v1/payments/{id}': {
        get: {
          tags: ['Payments'],
          summary: 'Retrieve full payment lifecycle, attempts, ledger postings & webhooks',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: {
            '200': { description: 'Payment details' },
            '404': { description: 'Payment not found' },
          },
        },
      },
      '/api/v1/payments/{id}/confirm': {
        post: {
          tags: ['Payments'],
          summary: 'Query provider to resolve an UNCERTAIN or PROCESSING payment',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: {
            '200': { description: 'Payment state resolved' },
            '422': { description: 'Invalid state transition' },
          },
        },
      },
      '/api/v1/refunds': {
        get: {
          tags: ['Refunds'],
          summary: 'List refund records with parent payment context',
          responses: { '200': { description: 'Refunds list' } },
        },
        post: {
          tags: ['Refunds'],
          summary: 'Create a full or partial refund respecting refundable balance bounds',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['paymentId', 'amountPaise', 'reason', 'idempotencyKey'],
                  properties: {
                    paymentId: { type: 'string', format: 'uuid' },
                    amountPaise: { type: 'integer', minimum: 1 },
                    reason: { type: 'string' },
                    idempotencyKey: { type: 'string' },
                    simulationOverride: { type: 'string', enum: ['SUCCEEDED', 'FAILED', 'TIMEOUT'] },
                  },
                },
              },
            },
          },
          responses: {
            '201': { description: 'Refund created' },
            '422': { description: 'Refund limit exceeded or payment not refundable' },
          },
        },
      },
      '/api/v1/refunds/{id}/retry': {
        post: {
          tags: ['Refunds'],
          summary: 'Retry a FAILED refund safely without double-counting',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Refund retried' } },
        },
      },
      '/api/v1/ledger/accounts': {
        get: {
          tags: ['Ledger'],
          summary: 'Retrieve authoritative ledger account balances and trial balance verification',
          responses: { '200': { description: 'Ledger accounts & trial balance' } },
        },
      },
      '/api/v1/ledger/transactions': {
        get: {
          tags: ['Ledger'],
          summary: 'List immutable double-entry journal transactions with debit/credit legs',
          responses: { '200': { description: 'Journal transactions' } },
        },
      },
      '/api/v1/ledger/compensate': {
        post: {
          tags: ['Ledger'],
          summary: 'Create a compensating reversal entry without altering historical records',
          responses: { '201': { description: 'Compensating entry posted' } },
        },
      },
      '/api/v1/webhooks/events': {
        get: {
          tags: ['Webhooks'],
          summary: 'List persisted webhook events and delivery attempts',
          responses: { '200': { description: 'Webhook events list' } },
        },
      },
      '/api/v1/webhooks/{id}/replay': {
        post: {
          tags: ['Webhooks'],
          summary: 'Safely replay a webhook event with idempotent consumer guard',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Webhook replay result' } },
        },
      },
      '/api/v1/reconciliation/run': {
        post: {
          tags: ['Reconciliation'],
          summary: 'Run settlement reconciliation against simulated provider records',
          responses: { '201': { description: 'Reconciliation run summary' } },
        },
      },
      '/api/v1/reconciliation/runs': {
        get: {
          tags: ['Reconciliation'],
          summary: 'Fetch reconciliation runs, discrepancy items, and provider settlement rows',
          responses: { '200': { description: 'Reconciliation state' } },
        },
      },
      '/api/v1/reconciliation/discrepancies': {
        patch: {
          tags: ['Reconciliation'],
          summary: 'Update discrepancy investigation or resolution status',
          responses: { '200': { description: 'Discrepancy updated' } },
        },
      },
      '/api/v1/simulator/scenarios': {
        post: {
          tags: ['Simulator'],
          summary: 'Execute one of the 7 distributed failure & concurrency scenarios against PostgreSQL',
          responses: { '200': { description: 'Scenario execution report' } },
        },
      },
    },
  };
}
