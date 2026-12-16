/**
 * A home as a shape on the ground, not a pin.
 *
 * A pin says roughly where; an outline says which pad, which is the question
 * asked at the gate. And because every home in the park is the same model,
 * every outline is the same rectangle -- so the drawing can be exact without
 * anybody surveying anything.
 *
 * Everything here works in degrees, because that is what a map consumes, and
 * converts through metres, because that is what a home is measured in. The
 * conversion is latitude-dependent: a degree of longitude is 111 km at the
 * equator and 91 km at Fayetteville, and using one number for both is how a
 * rectangle comes out as a parallelogram.
 */

/** A single-wide, in metres. 16 by 60 feet is the common model and the one
 *  Pamalee is being rebuilt with; both are overridable per park, because a
 *  double-wide park is the same maths with a different width. */
export const SINGLE_WIDE = { width: 4.88, length: 18.29 };

const EARTH = 6_378_137;
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

/** How many degrees a metre is, here. */
export function degreesPerMetre(lat: number) {
  return {
    lat: 1 / ((Math.PI / 180) * EARTH),
    lng: 1 / ((Math.PI / 180) * EARTH * Math.cos(rad(lat))),
  };
}

/**
 * The four corners of a home, as a closed ring.
 *
 * `bearing` is the way the home faces, in degrees clockwise from north --
 * the same convention a compass uses, so "the homes face the road running
 * north-east" is 45 and not something nobody can picture.
 *
 * Returned in GeoJSON order: [lng, lat], first point repeated last. Getting
 * that pair the wrong way round puts the park in the Indian Ocean, which is
 * at least an obvious failure.
 */
export function footprint(
  lat: number, lng: number, bearing: number,
  size = SINGLE_WIDE,
): number[][] {
  const per = degreesPerMetre(lat);
  const b = rad(bearing);
  const cos = Math.cos(b), sin = Math.sin(b);

  // Half-extents along the home's own axes: x across its width, y along its
  // length.
  const hw = size.width / 2;
  const hl = size.length / 2;

  const corners: [number, number][] = [
    [-hw, -hl], [hw, -hl], [hw, hl], [-hw, hl],
  ];

  const ring = corners.map(([x, y]) => {
    // Rotate into map axes. North is +y, east is +x, and the rotation is
    // clockwise, which flips the usual sign on the sine terms.
    const east = x * cos + y * sin;
    const north = -x * sin + y * cos;
    return [lng + east * per.lng, lat + north * per.lat];
  });
  ring.push(ring[0]);
  return ring;
}

/**
 * Which way a home faces, given the homes either side of it.
 *
 * A row of pads runs along a street, so the line through its neighbours IS
 * the street, and a home stands square to it. Working it out from the data
 * beats asking somebody for a number in degrees that they would have to go
 * and measure.
 */
/**
 * The middle of a closed ring, which for a pad is the middle of the home.
 *
 * The last point of a closed ring repeats the first, and counting it
 * twice pulls the answer towards that one corner -- about a metre and a
 * half on a single-wide, which is enough to make a home jump when it is
 * taken hold of.
 */
export function middleOfRing(ring: number[][] | undefined): [number, number] | null {
  if (!ring || ring.length < 3) return null;
  const closed = ring.length > 3
    && ring[0][0] === ring[ring.length - 1][0]
    && ring[0][1] === ring[ring.length - 1][1];
  const pts = closed ? ring.slice(0, -1) : ring;
  const n = pts.length;
  if (!n) return null;
  return [
    pts.reduce((a, q) => a + q[0], 0) / n,
    pts.reduce((a, q) => a + q[1], 0) / n,
  ];
}

export function bearingOf(from: [number, number], to: [number, number]): number {
  const [lng1, lat1] = from;
  const [lng2, lat2] = to;
  const y = Math.sin(rad(lng2 - lng1)) * Math.cos(rad(lat2));
  const x = Math.cos(rad(lat1)) * Math.sin(rad(lat2))
    - Math.sin(rad(lat1)) * Math.cos(rad(lat2)) * Math.cos(rad(lng2 - lng1));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

/** Metres between two points. Used to find a home's nearest neighbours, so
 *  the row it belongs to is worked out rather than declared. */
export function metresBetween(a: [number, number], b: [number, number]): number {
  const [lng1, lat1] = a;
  const [lng2, lat2] = b;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH * Math.asin(Math.sqrt(h));
}

/**
 * The way each home faces, from the shape of the row it sits in.
 *
 * Each home takes the bearing of the line through its two nearest
 * neighbours, turned ninety degrees so it stands across the street rather
 * than along it. A home on the end of a row has one neighbour and uses that;
 * a home on its own keeps whatever default it was given, because guessing
 * from nothing is how one pad ends up at a jaunty angle for no reason.
 */
export function bearingsForRow(
  homes: { lat: number; lng: number }[], fallback = 0,
): number[] {
  return homes.map((h, i) => {
    const others = homes
      .map((o, j) => ({ o, j, d: j === i ? Infinity : metresBetween([h.lng, h.lat], [o.lng, o.lat]) }))
      .filter((x) => Number.isFinite(x.d))
      .sort((a, b) => a.d - b.d)
      .slice(0, 2);

    if (!others.length) return fallback;
    // Two neighbours: the line between THEM is the street, and it passes
    // either side of this home. One neighbour: the line to it will do.
    const line = others.length === 2
      ? bearingOf([others[0].o.lng, others[0].o.lat], [others[1].o.lng, others[1].o.lat])
      : bearingOf([h.lng, h.lat], [others[0].o.lng, others[0].o.lat]);

    return half(line + 90);
  });
}

/**
 * An angle folded into half a turn, 0 up to but not including 180.
 *
 * A rectangle facing north and the same rectangle facing south are the same
 * rectangle, so half a turn is the whole range of meaningful answers. Which
 * of two equidistant neighbours happened to sort first was otherwise
 * deciding between 0 and 180 -- identical on screen, far apart as numbers,
 * and enough to make two homes in one row look like they disagreed.
 *
 * Rounded, and the top of the range snapped to the bottom, because a bearing
 * that comes out of trigonometry as 89.99999 folds to 179.99999 and lands at
 * the opposite end of a range it is supposed to be at the start of.
 */
export function half(angle: number): number {
  const a = ((angle % 180) + 180) % 180;
  const r = Math.round(a * 10) / 10;
  return r >= 179.9 || r < 0.1 ? 0 : r;
}

/**
 * A size somebody is halfway through typing.
 *
 * "I'm not able to change the width for the double wide ... I was trying to
 * clear it and write 28."
 *
 * The Wide and Long boxes are controlled by the size that has been APPLIED,
 * and the handler refused anything under four feet -- a rule this file's own
 * notes argued for, because a pad of no width is a pad nobody can find
 * again. It is the right rule about what to apply and the wrong rule about
 * what to SHOW. Clearing the box gives "", which reads as 0, which is under
 * four, so nothing was applied, the state never changed, and React put the
 * old number straight back. The same happens to the "2" of 28. Every route
 * to a two-digit number passes through a value the guard refuses, so a
 * double-wide could not be typed at all.
 *
 * So the two questions are separated. The box shows what was typed; only a
 * real measurement is applied. A half-typed box that is abandoned falls back
 * to the applied value, which is what `blur` is for at the call site.
 *
 * `apply` is null for empty, for rubbish, and for anything outside the
 * bounds -- the caller keeps its old size and keeps showing `show`.
 */
export function sizeTyped(
  text: string, min = 4, max = 200,
): { show: string; apply: number | null } {
  const show = text;
  const trimmed = text.trim();
  if (trimmed === "") return { show, apply: null };
  // Number("12abc") is NaN, but Number(" ") is 0 and Number("1e3") is 1000 --
  // so the digits are checked rather than trusting the coercion.
  if (!/^\d{1,3}(\.\d+)?$/.test(trimmed)) return { show, apply: null };
  const v = Number(trimmed);
  if (!Number.isFinite(v) || v < min || v > max) return { show, apply: null };
  return { show, apply: v };
}
