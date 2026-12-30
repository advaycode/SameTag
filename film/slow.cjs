/**
 * The server that is filmed. The camera needs FILM_SLOW times as long as the
 * film lasts, so the server's clock runs that much slower. What it does and
 * says is what it always does.
 */
const K = Number(process.env.FILM_SLOW ?? 3);
const RealDate = Date;
const start = RealDate.now();
const at = () => Math.round(start + (RealDate.now() - start) / K);
class FilmDate extends RealDate {
  constructor(...given) {
    if (given.length) super(...given);
    else super(at());
  }
  static now() {
    return at();
  }
}
// Next.js copies only what is Date's own.
FilmDate.parse = RealDate.parse;
FilmDate.UTC = RealDate.UTC;
globalThis.Date = FilmDate;
for (const name of ["setTimeout", "setInterval"]) {
  const real = globalThis[name];
  const slow = (run, wait = 0, ...rest) => real(run, wait > 20 ? wait * K : wait, ...rest);
  Object.defineProperties(slow, Object.fromEntries(Object.entries(Object.getOwnPropertyDescriptors(real)).filter(([key]) => key !== "length" && key !== "name" && key !== "prototype")));
  for (const sign of Object.getOwnPropertySymbols(real)) Object.defineProperty(slow, sign, Object.getOwnPropertyDescriptor(real, sign));
  globalThis[name] = slow;
}
