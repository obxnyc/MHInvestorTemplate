/**
 * One request that holds more than one repair.
 *
 * "Smoke Decter ,ceiling has wet spots" came in as one ticket on 1 December
 * 2026: one is somebody with a ladder, the other may be a roofer, and a single
 * ticket can only be given to one of them. This reads a request and offers the
 * problems it seems to hold. A person decides; nothing is split by itself.
 */
import { jobTitle, jobWords, tradeFromText } from "./desk";

export type Problem = { title: string; words: string; tradeId: string | null };

/** The note that says somebody looked and it is one repair after all. */
export const KEPT_WHOLE = "One repair, kept together";

const sentence = (s: string) => {
  const t = s.replace(/\s+/g, " ").replace(/^[\s,;.:-]+|[\s,;:-]+$/g, "")
    .replace(/^(?:and|also|lastly|plus|another thing)\b[\s,:]*/i, "");
  return t ? t[0]!.toUpperCase() + t.slice(1) : "";
};

const short = (s: string) => {
  const t = sentence(s).replace(/[.!?]+$/, "");
  return t.length <= 70 ? t : `${t.slice(0, 70).replace(/\s+\S*$/, "")}…`;
};

/** Words that could tie a sentence to a title. "the" ties it to everything. */
const telling = (s: string) => (s.toLowerCase().match(/[a-z]{4,}/g) ?? [])
  .filter((w) => !/^(?:that|this|have|has|with|from|they|there|what|when|does|issue|problem|room|living|been|need|needs)$/.test(w));

const sentences = (s: string) => s.split(/(?<=[.!?])\s+|\s+(?=also,? (?:the|my|our|there|i)\b)/i)
  .map((x) => x.trim()).filter((x) => /[a-z]{3}/i.test(x));

/**
 * The problems in a request, or nothing when it reads as one.
 *
 * Two signs only, both something the tenant did on purpose: a title written
 * as a list ("sink/stove/ceiling fan"), or a sentence that opens with "also"
 * or "lastly" and is about a different kind of work. The word "and" is not a
 * sign: "Living room and kitchen floor falling in" is one floor.
 */
export function problemsIn(summary: string, detail?: string | null): Problem[] {
  const title = jobTitle(summary, detail);
  const words = jobWords(summary, detail) ?? "";
  const said = sentences(words);

  const listed = title.split(/\s*[,;/+&]\s*/).filter((p) => (p.match(/[a-z]/gi) ?? []).length >= 3);
  if (listed.length > 1) {
    const kinds = listed.map((p) => tradeFromText(p));
    /* "Washer/dryer" is two words for one visit. */
    if (kinds[0] === null || kinds.some((k) => k !== kinds[0])) {
      /* Each sentence goes with the title it shares the most words with. */
      const home = said.map((s) => {
        const has = new Set(telling(s));
        const score = listed.map((p) => telling(p).filter((w) => has.has(w)).length);
        const best = Math.max(...score);
        return best > 0 ? score.indexOf(best) : -1;
      });
      return listed.slice(0, 5).map((p, i) => ({
        title: short(p), tradeId: kinds[i] ?? null,
        words: said.filter((_, k) => home[k] === i).map(sentence).join(" "),
      }));
    }
  }

  const groups: string[][] = [[]];
  for (const s of said) {
    if (/^(?:and )?(?:also|lastly|another thing)\b/i.test(s) && groups[0]!.length) groups.push([]);
    groups.at(-1)!.push(s);
  }
  if (groups.length < 2) return [];
  const all = groups.map((g) => ({ words: g.map(sentence).join(" "), tradeId: tradeFromText(g.join(" ")) }));
  /* A follow-up about the same thing ("also it is getting colder") stays. */
  if (all.some((g, i) => i > 0 && (g.tradeId === null || all.slice(0, i).some((h) => h.tradeId === g.tradeId)))) {
    return [];
  }
  return all.slice(0, 5).map((g, i) => ({
    ...g, title: i === 0 && tradeFromText(title) === g.tradeId ? short(title) : short(g.words.split(/(?<=[.!?])\s/)[0]!),
  }));
}
