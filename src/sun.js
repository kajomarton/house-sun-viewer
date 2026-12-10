// Sun position for the site: suncalc + conversion into the scene frame.
import SunCalc from 'suncalc';
import * as THREE from 'three';
import { azimuthToPlan } from './geometry.js';

// Wall-clock parts of an instant in a given IANA time zone.
function zonedParts(date, timeZone) {
  const f = new Intl.DateTimeFormat('en-GB', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  });
  const o = {};
  for (const { type, value } of f.formatToParts(date)) o[type] = Number(value);
  return o;
}

function tzOffsetMs(utcMs, timeZone) {
  const p = zonedParts(new Date(utcMs), timeZone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(utcMs / 1000) * 1000;
}

// Instant of the given wall-clock time in the time zone (handles DST).
export function zonedToInstant({ year, month, day, hour, minute, second = 0 }, timeZone) {
  const guess = Date.UTC(year, month - 1, day, hour, minute, second);
  let t = guess - tzOffsetMs(guess, timeZone);
  t = guess - tzOffsetMs(t, timeZone);
  return new Date(t);
}

// Same local time of day as `now` (site time zone), in the chosen month (1-12) of the current year.
export function dateForMonth(month, now, timeZone) {
  const p = zonedParts(now, timeZone);
  const daysInMonth = new Date(Date.UTC(p.year, month, 0)).getUTCDate();
  return zonedToInstant({ year: p.year, month, day: Math.min(p.day, daysInMonth), hour: p.hour, minute: p.minute }, timeZone);
}

export function currentMonth(now, timeZone) {
  return zonedParts(now, timeZone).month;
}

export function formatLocal(date, timeZone) {
  return new Intl.DateTimeFormat('sk-SK', { timeZone, day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(date);
}

/**
 * Sun position for an instant. Returns altitude and true azimuth in degrees and the unit
 * vector towards the sun in scene coordinates.
 */
export function sunPosition(date, site) {
  const { azimuth, altitude } = SunCalc.getPosition(date, site.lat, site.lon);
  // suncalc azimuth: 0 = south, positive towards west -> compass azimuth from north
  const azDeg = (THREE.MathUtils.radToDeg(azimuth) + 180 + 360) % 360;
  const altDeg = THREE.MathUtils.radToDeg(altitude);
  const [px, py] = azimuthToPlan(azDeg, site.northAngleDeg);
  const ca = Math.cos(altitude);
  const dir = new THREE.Vector3(px * ca, Math.sin(altitude), py * ca).normalize();
  return { azimuthDeg: azDeg, altitudeDeg: altDeg, dir };
}
