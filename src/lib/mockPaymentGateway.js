// Simulated payment gateway for mock payments and refunds.
// Never accepts or logs sensitive financial details like card numbers.

export class MockPaymentGateway {
  async charge({ amountCents, currency = 'kobo', shouldDecline = false, declineReason = 'Card declined' } = {}) {
    if (shouldDecline) {
      return {
        success: false,
        declined: true,
        reason: declineReason,
      };
    }

    const transactionId = `txn_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    return {
      success: true,
      transactionId,
      amountCents,
      currency,
      chargedAt: new Date().toISOString(),
    };
  }

  async refund({ transactionId, amountCents, currency = 'kobo' } = {}) {
    const refundId = `ref_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    return {
      success: true,
      refundId,
      transactionId: transactionId || null,
      amountCents,
      currency,
      refundedAt: new Date().toISOString(),
    };
  }
}

export function createMockPaymentGateway() {
  return new MockPaymentGateway();
}
