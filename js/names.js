// The computer riders' names: the [bots] table of the texts (bots.0, bots.1, ... with no gaps),
// counted from the table, so adding or removing a name needs no change here. Seat 100 + i is
// name i, round again when there are more computer riders than names.

/** How many names the texts have. */
export function botCount(t) {
  let n = 0;
  while (t.has(`bots.${n}`)) n++;
  return n;
}

/** The name of the computer rider in `seat` (100, 101, ...). */
export function botName(t, seat, n = botCount(t)) {
  return n ? t(`bots.${(((seat - 100) % n) + n) % n}`) : '?';
}
