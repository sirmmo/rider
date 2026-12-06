// Personality: the customers who open the door (invented, affectionate, a different cast in each
// city: a Bolognese nonna, a Roman taxi-driver's wife, a New York night-shift nurse...), and the
// algorithm's jokes, a gentle satire of the platform (never of riders, never of real places: the
// kitchens are OpenStreetMap's names and are never rated). Texts in the game's i18n, [cust] and
// [joke]; picked by a stable hash (the same order, the same words).

/** The cast of a city: its group of texts. */
export const CAST = {
  bologna: 'bologna', roma: 'roma', milano: 'milano', isola: 'milano', 'quarto-oggiaro': 'milano', rogoredo: 'milano',
  monterotondo: 'monterotondo', 'monterotondo-scalo': 'monterotondo', paris: 'paris', berlin: 'berlin', 'new-york': 'newyork',
};

/** What the customer says at the door (a special order has its own). */
export function customerLine(ctx, o, st) {
  const { t } = ctx;
  if (o.special && t.has(`cust.special_${o.special}`)) return t(`cust.special_${o.special}`, {}, o.id);
  if (o.noShow) return t('cust.noshow', {}, o.id);
  const group = CAST[ctx.city.id] || 'other';
  const night = Math.floor(((st.start + st.t) / 3600) % 24) >= 21;
  if (night && t.has(`cust.${group}_night`) && o.id % 3 === 0) return t(`cust.${group}_night`, {}, o.id);
  return t(`cust.${group}`, {}, o.id);
}

/** The algorithm's joke for a moment (start, idle, red, fall, late, delivered, combo_lost, random). */
export function joke(t, why, n) {
  return t.has(`joke.${why}`) ? t(`joke.${why}`, {}, n) : null;
}
