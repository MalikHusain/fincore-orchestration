import { eq } from 'drizzle-orm';
import { getDb, schema } from '@/db';
import { generatePrefixedId } from '@/lib/crypto';

export type ProviderOutcome = 'SUCCEEDED' | 'FAILED' | 'TIMEOUT' | 'UNAVAILABLE';

export interface ProviderChargeRequest {
  paymentId: string;
  paymentRef: string;
  amountPaise: number;
  currency: string;
  paymentMethod: string;
  customerId: string;
  simulationOverride?: ProviderOutcome;
}

export interface ProviderChargeResult {
  outcome: ProviderOutcome;
  providerTransactionId: string | null;
  latencyMs: number;
  failureCode?: string;
  failureReason?: string;
  rawResponse: Record<string, unknown>;
}

export interface ProviderRefundRequest {
  paymentId: string;
  providerTransactionId: string | null;
  refundRef: string;
  amountPaise: number;
  simulationOverride?: 'SUCCEEDED' | 'FAILED' | 'TIMEOUT';
}

export interface ProviderRefundResult {
  outcome: 'SUCCEEDED' | 'FAILED' | 'TIMEOUT';
  providerRefundId: string | null;
  latencyMs: number;
  failureReason?: string;
  rawResponse: Record<string, unknown>;
}

export interface PaymentProviderAdapter {
  readonly providerId: string;
  charge(
    config: typeof schema.providers.$inferSelect,
    req: ProviderChargeRequest,
  ): Promise<ProviderChargeResult>;
  refund(
    config: typeof schema.providers.$inferSelect,
    req: ProviderRefundRequest,
  ): Promise<ProviderRefundResult>;
  queryStatus(
    config: typeof schema.providers.$inferSelect,
    providerTransactionId: string,
    forceOutcome?: 'SUCCEEDED' | 'FAILED',
  ): Promise<{ status: 'SUCCEEDED' | 'FAILED' | 'PROCESSING'; providerTransactionId: string; rawResponse: Record<string, unknown> }>;
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, Math.min(ms, 1500)));
}

class SimulatedGatewayAdapter implements PaymentProviderAdapter {
  constructor(
    public readonly providerId: string,
    private readonly prefix: string,
  ) {}

  async charge(
    config: typeof schema.providers.$inferSelect,
    req: ProviderChargeRequest,
  ): Promise<ProviderChargeResult> {
    const start = Date.now();
    await sleep(config.simulatedLatencyMs);

    let outcome: ProviderOutcome = req.simulationOverride ?? config.defaultOutcome;

    if (!req.simulationOverride && config.failureRateBps > 0 && outcome === 'SUCCEEDED') {
      const roll = Math.floor(Math.random() * 10_000);
      if (roll < config.failureRateBps) {
        outcome = 'FAILED';
      }
    }

    const latencyMs = Math.max(Date.now() - start, config.simulatedLatencyMs);
    const providerTxId = `${this.prefix}_${req.paymentRef.replace('pay_', '')}`;

    if (outcome === 'SUCCEEDED') {
      return {
        outcome: 'SUCCEEDED',
        providerTransactionId: providerTxId,
        latencyMs,
        rawResponse: {
          provider: config.id,
          providerTransactionId: providerTxId,
          status: 'CAPTURED',
          amountPaise: req.amountPaise,
          currency: req.currency,
          timestamp: new Date().toISOString(),
        },
      };
    }

    if (outcome === 'TIMEOUT') {
      return {
        outcome: 'TIMEOUT',
        providerTransactionId: providerTxId,
        latencyMs: Math.max(latencyMs, 1200),
        failureCode: 'GATEWAY_TIMEOUT',
        failureReason: `${config.name} did not respond within the SLA window; actual outcome is unknown until reconciled.`,
        rawResponse: {
          provider: config.id,
          providerTransactionId: providerTxId,
          status: 'TIMEOUT_UNKNOWN',
          note: 'Request may have been processed upstream; do not retry with a new payment.',
        },
      };
    }

    if (outcome === 'UNAVAILABLE') {
      return {
        outcome: 'UNAVAILABLE',
        providerTransactionId: null,
        latencyMs,
        failureCode: 'PROVIDER_503',
        failureReason: `${config.name} upstream circuit is temporarily unavailable (503).`,
        rawResponse: {
          provider: config.id,
          status: 'SERVICE_UNAVAILABLE',
          httpStatus: 503,
        },
      };
    }

    return {
      outcome: 'FAILED',
      providerTransactionId: providerTxId,
      latencyMs,
      failureCode: 'PAYMENT_DECLINED',
      failureReason: `${config.name} declined the ${req.paymentMethod} authorization.`,
      rawResponse: {
        provider: config.id,
        providerTransactionId: providerTxId,
        status: 'DECLINED',
        declineReason: 'INSUFFICIENT_FUNDS_OR_RISK_REJECT',
      },
    };
  }

  async refund(
    config: typeof schema.providers.$inferSelect,
    req: ProviderRefundRequest,
  ): Promise<ProviderRefundResult> {
    const start = Date.now();
    await sleep(Math.min(config.simulatedLatencyMs, 250));
    const outcome = req.simulationOverride ?? 'SUCCEEDED';
    const latencyMs = Math.max(Date.now() - start, 40);
    const providerRefundId = `${this.prefix}_rf_${generatePrefixedId('r').slice(2)}`;

    if (outcome === 'SUCCEEDED') {
      return {
        outcome: 'SUCCEEDED',
        providerRefundId,
        latencyMs,
        rawResponse: {
          provider: config.id,
          providerRefundId,
          originalProviderTxId: req.providerTransactionId,
          amountPaise: req.amountPaise,
          status: 'REFUND_SETTLED',
        },
      };
    }

    if (outcome === 'TIMEOUT') {
      return {
        outcome: 'TIMEOUT',
        providerRefundId: null,
        latencyMs: 950,
        failureReason: `${config.name} timed out during refund submission.`,
        rawResponse: {
          provider: config.id,
          status: 'REFUND_TIMEOUT',
        },
      };
    }

    return {
      outcome: 'FAILED',
      providerRefundId: null,
      latencyMs,
      failureReason: `${config.name} rejected refund due to simulated bank rail error.`,
      rawResponse: {
        provider: config.id,
        status: 'REFUND_REJECTED',
        code: 'RAIL_ERR_502',
      },
    };
  }

  async queryStatus(
    config: typeof schema.providers.$inferSelect,
    providerTransactionId: string,
    forceOutcome: 'SUCCEEDED' | 'FAILED' = 'SUCCEEDED',
  ) {
    await sleep(60);
    return {
      status: forceOutcome,
      providerTransactionId,
      rawResponse: {
        provider: config.id,
        providerTransactionId,
        queriedAt: new Date().toISOString(),
        authoritativeStatus: forceOutcome,
      },
    };
  }
}

const ADAPTER_REGISTRY: Record<string, PaymentProviderAdapter> = {
  provider_alpha: new SimulatedGatewayAdapter('provider_alpha', 'alp'),
  provider_beta: new SimulatedGatewayAdapter('provider_beta', 'bet'),
  provider_gamma: new SimulatedGatewayAdapter('provider_gamma', 'gam'),
};

export function getProviderAdapter(providerId: string): PaymentProviderAdapter {
  return ADAPTER_REGISTRY[providerId] ?? new SimulatedGatewayAdapter(providerId, 'ext');
}

export async function getProviderConfig(providerId: string) {
  const db = getDb();
  const [provider] = await db
    .select()
    .from(schema.providers)
    .where(eq(schema.providers.id, providerId))
    .limit(1);
  return provider ?? null;
}
