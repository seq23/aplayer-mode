// PGlite's clock is Date.now(), which steps in whole milliseconds, so two rows written back to back
// can share one now(). "The latest row wins" then falls to a random uuid: a withdrawn consent read as
// still granted 86 times in 200. Postgres in production stamps microseconds, so the test database's
// clock never returns the same instant twice.
//
// Importing this file is enough for that (daily-loop-db and consent-db do: in the shared real-chain.mjs it made
// app-review-db take 57 s instead of 11 s). setDbClock() also moves the database to a later date, so a
// test can stand on any weekday and hour. Forward only: go back, and Postgres' own timers are suddenly
// due months from now, Node fires them every millisecond and the test process never exits.
const wall = Date.now.bind(Date);
let offset = 0;
let last = 0;
Date.now = () => {
  last = Math.max(wall() + offset, last + 1);
  return last;
};

export function setDbClock(iso) {
  const at = Date.parse(iso);
  if (!(at >= last)) throw new Error(`the database clock only moves forward, not to ${iso}`);
  offset = at - wall();
}
