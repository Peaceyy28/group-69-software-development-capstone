export const systemClock = {
  now() {
    return new Date();
  },
};

export function createFakeClock(initial = '2026-06-01T12:00:00.000Z') {
  let currentMs = typeof initial === 'number' ? initial : new Date(initial).getTime();

  return {
    now() {
      return new Date(currentMs);
    },
    set(time) {
      currentMs = typeof time === 'number' ? time : new Date(time).getTime();
    },
    advance(ms) {
      currentMs += ms;
    },
  };
}