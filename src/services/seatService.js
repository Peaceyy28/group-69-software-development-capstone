export function createSeatService({ repository, onSeatsFreed } = {}) {
  let freedHandler = onSeatsFreed ?? null;

  return {
    setOnSeatsFreed(handler) {
      freedHandler = handler;
    },

    async releaseSeats(tierId, quantity) {
      const released = await repository.releaseSeats(tierId, quantity);
      if (released && freedHandler) {
        await freedHandler(tierId);
      }
      return released;
    },
  };
}