// PGlite's clock is Date.now(), which steps in whole milliseconds, so two rows written back to back
// can share one now(). "The latest row wins" then falls to a random uuid: a withdrawn consent read as
// still granted 86 times in 200. Postgres in production stamps microseconds, so the test database's
// clock never returns the same instant twice.
//
// Importing this file is enough for that. setDbClock() also fixes where the clock starts, so a test
// can stand on any weekday and hour; setDbClock() with nothing goes back to the real time.
const wall = Date.now.bind(Date);
let offset = 0;
let last = 0;
Date.now = () => {
  last = Math.max(wall() + offset, last + 1);
  return last;
};

export function setDbClock(iso) {
  offset = iso ? Date.parse(iso) - wall() : 0;
  last = 0;
}
