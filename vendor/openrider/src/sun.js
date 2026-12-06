// The sun over a city at a time of day: its height (for day and night, and the shadows' length)
// and its bearing (the shadows' direction). Adapted from Dirigente Movimento's js/daylight.js
// (sirmmo/dirigente-movimento, GPL-3.0-or-later): a small solar model (declination, the equation
// of time, the local time zone with summer time), good to a few minutes, plus the azimuth.

/** lat, lon; date "YYYYMMDD"; secs after local midnight -> { alt (degrees), az (degrees from north, clockwise), light (0 night .. 1 day) }. */
export function sunAt(lat, lon, date, secs) {
  const [y, m, d] = [Number(date.slice(0, 4)), Number(date.slice(4, 6)), Number(date.slice(6, 8))];
  const N = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 0)) / 864e5);
  const summer = m > 3 && m < 11;     // summer time, near enough (April to October)
  const tz = lon < -30 ? (summer ? -4 : -5) : (summer ? 2 : 1);
  const B = 2 * Math.PI * (N - 81) / 364;
  const eot = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
  const solar = secs / 60 - tz * 60 + lon * 4 + eot;
  const H = (solar / 4 - 180) * Math.PI / 180;
  const dec = -23.44 * Math.PI / 180 * Math.cos(2 * Math.PI / 365 * (N + 10));
  const phi = lat * Math.PI / 180;
  const sinAlt = Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H);
  const alt = Math.asin(sinAlt);
  const cosAz = (Math.sin(dec) - Math.sin(alt) * Math.sin(phi)) / (Math.cos(alt) * Math.cos(phi) || 1e-9);
  let az = Math.acos(Math.max(-1, Math.min(1, cosAz))) * 180 / Math.PI;
  if (H > 0) az = 360 - az;
  const altD = alt * 180 / Math.PI;
  return { alt: altD, az, light: Math.max(0, Math.min(1, (altD + 6) / 12)) };
}
