import { editsWithin, slack } from "./fuzzy";

/**
 * Searching a list of homes, people and repairs the way somebody types.
 *
 * "Lot 48" is written "Lot #48", "Rd48" and "Lot #048" depending on who
 * entered it, a tenant's own report says "Smoke Decter", and the person
 * searching misspells too. So a number is compared as a number, a word is
 * allowed to be slightly wrong, and every word typed has to be found
 * somewhere on the row.
 *
 * CLOSE IS KEPT APART FROM EXACT. A misspelling is a guess, and a guess mixed
 * in with real matches makes both hard to trust, so `find` hands back two
 * lists and the screen says which is which.
 *
 * A NUMBER IS NEVER GUESSED AT. Lot 48 and lot 49 are one key apart and are
 * two different families.
 */
export type Fields = {
  /** Where it is. The last number in it is taken as the lot. */
  place?: (string | null | undefined)[];
  /** Names, titles, what was said. */
  words?: (string | null | undefined)[];
  phone?: (string | null | undefined)[];
};

const LONG: Record<string, string> = {
  rd: "road", st: "street", ln: "lane", dr: "drive", ct: "court", cir: "circle",
  ave: "avenue", av: "avenue", hwy: "highway", blvd: "boulevard", pl: "place",
  n: "north", s: "south", e: "east", w: "west",
};
const FILLER = new Set(["the", "at", "on", "in", "for", "of", "a", "an", "is", "and"]);
const LOT = "lot|lt|unit|apt|trailer|space|number|no";

/** Lower case, one space between things, "#048" and "Rd48" as plain numbers. */
export function plain(s: string): string {
  return s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f'’]/g, "")
    .replace(/&#?\w+;/g, " ").replace(/[^a-z0-9]+/g, " ")
    .replace(/([a-z])(\d)/g, "$1 $2").replace(/\b0+(?=\d)/g, "")
    .replace(/\s+/g, " ").trim();
}

type Term = { lot: string } | { num: string } | { word: string };

function termsOf(query: string): Term[] {
  // A phone number however it is punctuated is one thing, not three.
  if (/^[\d\s().+-]+$/.test(query) && query.replace(/\D/g, "").length >= 7) {
    return [{ num: query.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "") }];
  }
  const q = plain(query.replace(/#\s*(?=\d)/g, " lot "));
  const out: Term[] = [];
  const rest = q.replace(
    new RegExp(`\\b(?:(?:${LOT}) )+(\\d+[a-z]?)\\b`, "g"),
    (_m, n: string) => { out.push({ lot: n }); return " "; });
  const parts = rest.split(" ").filter(Boolean);
  const useful = parts.filter((p) => !FILLER.has(p));
  for (const p of useful.length || out.length ? useful : parts) {
    out.push(/^\d/.test(p) ? { num: p } : { word: p });
  }
  return out;
}

type Row = { place: string[]; all: string[]; pairs: string[]; text: string; lot: string | null; phone: string };

function rowOf(f: Fields): Row {
  const join = (x?: (string | null | undefined)[]) => plain((x ?? []).filter(Boolean).join(" "));
  const place = join(f.place).split(" ").filter(Boolean);
  const said = join(f.words).split(" ").filter(Boolean);
  const all = [...place, ...said].flatMap((w) => (LONG[w] ? [w, LONG[w]!] : [w]));
  return {
    place, all,
    // "backdoor" finds "back door".
    pairs: said.slice(1).map((w, i) => said[i]! + w),
    text: said.join(" "),
    lot: place.filter((w) => /^\d/.test(w)).at(-1) ?? null,
    phone: (f.phone ?? []).map((p) => (p ?? "").replace(/\D/g, "")).join(" "),
  };
}

function near(part: string, word: string): boolean {
  if (/^\d/.test(word) || part.length < 4) return false;
  const n = Math.max(part.length, word.length);
  const max = n >= 8 ? 3 : slack(n);
  // More than one letter out has to start the same, unless the word is long:
  // "heater" and "water" are two edits apart and are not the same complaint,
  // while "fridgerator" is plainly a refrigerator.
  const ok = (w: string) => {
    const d = editsWithin(part, w, max);
    return d !== null && (d <= 1 || part[0] === w[0] || d * 4 <= n);
  };
  // Half a word, still being typed, with a slip in it.
  return ok(word) || (part.length >= 5 && word.length > part.length
    && editsWithin(part, word.slice(0, part.length), 1) !== null);
}

/** 0 found, 1 the start of a longer number, 2 a close spelling, null not there. */
function termOn(t: Term, r: Row): 0 | 1 | 2 | null {
  if ("lot" in t) {
    if (r.lot === t.lot) return 0;
    if (new RegExp(`\\b(?:${LOT}) ${t.lot}\\b`).test(r.text)) return 0;
    return r.place.some((w) => w === t.lot) || r.lot?.startsWith(t.lot) ? 1 : null;
  }
  if ("num" in t) {
    if (r.all.includes(t.num)) return 0;
    if (t.num.length >= 7) return r.phone.includes(t.num) ? 0 : null;
    if (t.num.length >= 2 && r.place.some((w) => w.startsWith(t.num))) return 1;
    return t.num.length >= 3 && r.phone.includes(t.num) ? 1 : null;
  }
  const { word } = t;
  if (r.all.some((w) => w.startsWith(word) || (word.length >= 4 && w.includes(word)))
    || (LONG[word] && r.all.includes(LONG[word]!))
    || (word.length >= 5 && r.pairs.some((w) => w.startsWith(word)))) return 0;
  return r.all.some((w) => near(word, w)) ? 2 : null;
}

export type Found<T> = { hits: T[]; close: T[] };

/** The rows that match, in the order they came, and the close ones apart. */
export function find<T>(query: string, rows: T[], fields: (row: T) => Fields): Found<T> {
  const terms = termsOf(query);
  if (!terms.length) return { hits: rows, close: [] };
  const by: [T[], T[], T[], T[]] = [[], [], [], []];
  for (const row of rows) {
    const r = rowOf(fields(row));
    const got = terms.map((t) => termOn(t, r));
    if (got.includes(null)) continue;
    by[(got.includes(2) ? 2 : 0) + (got.includes(1) ? 1 : 0) as 0 | 1 | 2 | 3].push(row);
  }
  // "Lot 4" is lot 4. Lot 48 is offered only when there is no lot 4.
  const hits = by[0].length ? by[0] : by[1];
  return { hits, close: by[2].length ? by[2] : hits.length ? [] : by[3] };
}
