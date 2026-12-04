// Seat inventory service providing atomic reservation, single-release guarantees,
// and waitlist handoff callbacks whenever seats become available.

export class SeatService {
  #repo;
  #listeners = [];

  constructor(repo) {
    if (!repo) {
      throw new TypeError('A repository instance is required by SeatService');
    }
    this.#repo = repo;
  }

  onSeatsFreed(listener) {
    if (typeof listener === 'function') {
      this.#listeners.push(listener);
    }
  }

  async reserve(tierId, quantity) {
    if (typeof this.#repo.reserveSeats === 'function' && this.#repo.useAtomicReservation !== false) {
      return this.#repo.reserveSeats(tierId, quantity);
    }

    // Non-atomic fallback used exclusively to demonstrate Build 5 overselling bug
    const tier = await this.#repo.findTierById(tierId);
    if (!tier) return false;
    await this.#repo.updateTier(tier.id, { sold: tier.sold + quantity });
    return true;
  }

  async release(tierId, quantity, { notifyWaitlist = true } = {}) {
    let released = false;
    if (typeof this.#repo.releaseSeats === 'function' && this.#repo.useAtomicReservation !== false) {
      released = await this.#repo.releaseSeats(tierId, quantity);
    } else {
      const tier = await this.#repo.findTierById(tierId);
      if (tier) {
        const updatedSold = Math.max(0, tier.sold - quantity);
        await this.#repo.updateTier(tier.id, { sold: updatedSold });
        released = true;
      }
    }

    if (released && notifyWaitlist) {
      for (const listener of this.#listeners) {
        await listener(tierId, quantity);
      }
    }

    return released;
  }
}

export function createSeatService(repo) {
  return new SeatService(repo);
}
