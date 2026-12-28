// Buying: the county owner list, the leads worked off it, and the call log.
//
// Two halves. The first runs `lib/buying.ts` for real against the shapes the
// county records actually contain -- the 1/1/1900 placeholder, the city field
// that holds the whole tail of the address, the pipe list with empty entries.
// The second is the source rules, which is where the teeth are: the faults
// that matter here are a list that silently stops at a thousand rows, a
// filter that is read and never applied, and a touch log that records nobody
// as having made the call, and none of those is visible in a type or in a
// picture.
//
//   node lib/__fixtures__/buying-check.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import ts from "typescript";

const here = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const load = async (f) => {
  const out = join(tmpdir(), `buying-${f.replace(/\W/g, "_")}-${process.pid}.mjs`);
  writeFileSync(out, ts.transpileModule(readFileSync(join(here, f), "utf8"),
    { compilerOptions: { target: 99, module: 99 } }).outputText);
  return import(out);
};
const src = (f) => readFileSync(join(here, f), "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const results = [];
const t = (name, fn) => {
  let ok = false, why = "";
  try { ok = Boolean(fn()); } catch (e) { why = ` (threw: ${e.message})`; }
  results.push(`${ok ? "  ok " : "FAIL"}  ${name}${why}`);
};

/** The body of a named function, by brace matching from its declaration.
 *
 *  An anchor of the "find the name, then look at the next N characters" kind
 *  runs on past its own block and matches the one after it, which is how a
 *  sign-off reaching every person's shifts once passed. */
const fnBody = (text, decl) => {
  const i = text.indexOf(decl);
  if (i < 0) return "";
  let depth = 0, start = -1;
  for (let j = i; j < text.length; j++) {
    if (text[j] === "{") { if (start < 0) start = j; depth++; }
    else if (text[j] === "}") { depth--; if (depth === 0 && start >= 0) return text.slice(start, j + 1); }
  }
  return "";
};

const B = await load("lib/buying.ts");
const A = await load("lib/areas.ts");

// ---------------------------------------------------------------------------
// What the county records actually say
// ---------------------------------------------------------------------------

// Three cases, and they have to be three. With only the empty string, "the
// placeholder is not a date" and "an empty field is not a date" are the same
// rule and deleting the first one changes nothing.
t("1/1/1900 is the register's shrug, not a date", () =>
  B.soldOn("1/1/1900 12:00:00 AM") === null && B.soldOn("01/01/1900") === null);
t("an empty field is not a date either", () =>
  B.soldOn("") === null && B.soldOn(null) === null && B.soldOn("   ") === null);
t("but a month on the record is kept", () => B.soldOn("09/2019") === "09/2019");
t("and the time of day comes off a real one", () =>
  B.soldOn("03/14/2021 12:00:00 AM") === "03/14/2021");

// The two shapes this loader wrote. With only the tidy one, the whole reason
// `mailingOf` exists is untestable.
t("a city holding its own state and zip is one line, not four", () => {
  const got = B.mailingOf({
    mailAddress: "6400 TELEGRAPH RD STE 2000", mailCity: "BLOOMFIELD HILLS MI 48301-1722",
    mailState: "", mailZip: "",
  });
  return got.length === 2 && got[1] === "BLOOMFIELD HILLS MI 48301-1722"
    && !got.join("|").includes(", ,");
});
t("and parts given separately are joined properly", () => {
  const got = B.mailingOf({
    mailAddress: "1270 SHADY VALLEY LANE", mailCity: "CLAREMONT",
    mailState: "NC", mailZip: "28610-7402",
  });
  return got.length === 2 && got[1] === "CLAREMONT, NC 28610-7402";
});
t("an owner with no address on file gets no blank lines", () =>
  B.mailingOf({ mailAddress: "", mailCity: " ", mailState: null, mailZip: "" }).length === 0);

t("a parcel with no site address is not drawn as a blank row", () => {
  const got = B.sitesOf(",  | 1105 SHADY VALLEY LN,  | 1106 SHADY VALLEY LN, ");
  return got.length === 2 && got[0] === "1105 SHADY VALLEY LN";
});
t("and an owner with no sites at all is an empty list", () =>
  B.sitesOf(null).length === 0 && B.sitesOf("").length === 0);

// ---------------------------------------------------------------------------
// What is owed
// ---------------------------------------------------------------------------
t("yesterday is overdue and today is today", () =>
  B.dueOf("2026-12-20", "2026-12-21") === "overdue"
  && B.dueOf("2026-12-21", "2026-12-21") === "today");
t("this week and later are told apart", () =>
  B.dueOf("2026-12-24", "2026-12-21") === "soon"
  && B.dueOf("2027-02-01", "2026-12-21") === "later");
t("no date is its own answer, not overdue", () =>
  B.dueOf(null, "2026-12-21") === "none" && B.dueOf("", "2026-12-21") === "none");
// A date has no time zone, and this one is answered against the day it was
// handed rather than against the clock -- which is the whole reason `today` is
// an argument: a function that reads the clock cannot be asked about a
// particular day, and that is what the overdue list is.
//
// THE OBVIOUS FAULT HERE IS A NO-OP. Swapping the string comparison for
// `new Date(d) < new Date(today)` changes nothing: both sides parse to UTC
// midnight and sort identically, so a check written against that fault passes
// with it applied and proves nothing. The fault that is real is reading the
// clock instead of the argument, and only a day far from the real one can ask
// it -- past relative to `today`, future relative to now.
t("the day it is asked about is the one it answers for", () =>
  B.dueOf("2027-06-01", "2027-12-01") === "overdue"
  && B.dueOf("2027-06-01", "2027-01-15") === "later");
t("today is Eastern, where the parks are", () =>
  // 02:00 UTC on the 21st is still the 20th in New York. A server reading its
  // own clock calls a follow-up overdue a few hours early every evening.
  B.todayEastern(new Date("2026-12-21T02:00:00Z")) === "2026-12-20"
  && B.todayEastern(new Date("2026-12-21T14:00:00Z")) === "2026-12-21");

const owner = (key, parcels = 1) => ({
  key, owner: `OWNER ${key}`, owner2: null, mailAddress: null, mailCity: null,
  mailState: null, mailZip: null, parcels, acres: null, assessedValue: null,
  counties: "Burke", strong: true, outOfState: false, earliestSale: null,
  lat: null, lon: null,
});
const lead = (over) => ({
  stage: "talking", starred: false, nextTouch: null, phone: null, email: null,
  notes: null, updatedAt: "2026-12-01T00:00:00Z", ...over,
});

// The fixture is built so that the wrong answer is a DIFFERENT answer. A
// starred row with nothing owed, beside an overdue row that is not starred:
// with the star on the overdue one, "starred first" and "overdue first" agree
// and the rule they disagree about cannot be asked.
const TODAY = "2026-12-21";
const rows = [
  { owner: owner("star"), lead: lead({ starred: true }), touches: 0, lastTouch: null },
  { owner: owner("late"), lead: lead({ nextTouch: "2026-12-10" }), touches: 2, lastTouch: null },
  { owner: owner("soon"), lead: lead({ nextTouch: "2026-12-23" }), touches: 0, lastTouch: null },
  { owner: owner("dead"), lead: lead({ stage: "dead", nextTouch: "2026-11-01" }), touches: 1, lastTouch: null },
  { owner: owner("cold"), lead: null, touches: 0, lastTouch: null },
];

t("the call that was due last week comes before the starred one with nothing owed", () => {
  const got = B.byNext(rows, TODAY).map((r) => r.owner.key);
  return got.indexOf("late") < got.indexOf("star");
});
t("and a star still wins inside its own band", () => {
  const two = [
    { owner: owner("plain"), lead: lead({}), touches: 0, lastTouch: null },
    { owner: owner("stary"), lead: lead({ starred: true }), touches: 0, lastTouch: null },
  ];
  return B.byNext(two, TODAY)[0].owner.key === "stary";
});
t("a park we said no to is not owed a call", () => {
  // The dead row's date is a month overdue. Counting it is the difference
  // between 2 and 1, so the rule is asked rather than assumed.
  return B.owed(rows, TODAY) === 1;
});

/* FOUND BY LOOKING AT IT, not by any of the checks above.
 *
 * The first thing on the screen was the park that had said no, at the top of
 * the list, flagged Overdue -- because it carried a date from before it said
 * no and the SORT asked whether the date had passed while the COUNT asked
 * whether a call was owed. Both readings were defensible; together they were
 * a list whose first row contradicted the heading over it. One function
 * answers it now, and all three read it.
 *
 * The fixture can tell the two apart: `dead` is a month overdue, so a sort
 * that reads the raw date puts it first and a sort that reads the lead puts
 * it last. */
t("nothing is owed on a park that has settled, whatever date is on it", () =>
  B.dueFor(lead({ stage: "dead", nextTouch: "2026-11-01" }), TODAY) === "none"
  && B.dueFor(lead({ stage: "closed", nextTouch: "2026-11-01" }), TODAY) === "none"
  // ... and the same date on a live one still is.
  && B.dueFor(lead({ stage: "talking", nextTouch: "2026-11-01" }), TODAY) === "overdue");
t("and it sinks to the bottom of the list rather than heading it", () => {
  const got = B.byNext(rows, TODAY).map((r) => r.owner.key);
  return got[got.length - 1] === "dead" && got.indexOf("dead") > got.indexOf("cold");
});
t("the card reads the same rule as the sort and the count", () =>
  /const d = dueFor\(lead, today\)/.test(src("components/BuyingBoard.tsx"))
  && !/dueOf\(/.test(src("components/BuyingBoard.tsx")));
t("and one due today is owed", () =>
  B.owed([{ owner: owner("now"), lead: lead({ nextTouch: TODAY }), touches: 0, lastTouch: null }],
         TODAY) === 1);
t("an owner nobody has touched is not owed anything", () =>
  B.owed([{ owner: owner("cold"), lead: null, touches: 0, lastTouch: null }], TODAY) === 0);

t("two names on the deed are both said", () =>
  B.nameOf({ owner: "GRUBB, KRISTIE", owner2: "GRUBB, J" }) === "GRUBB, KRISTIE & GRUBB, J");
t("the same name twice is said once", () =>
  B.nameOf({ owner: "ACME LLC", owner2: "ACME LLC" }) === "ACME LLC");
t("and a record with no name says so rather than being blank", () =>
  B.nameOf({ owner: null, owner2: "" }).length > 0);

t("the stages are the eight the database will accept", () =>
  B.STAGE_KEYS.join(",") === "new,researching,contacted,talking,offer,contract,closed,dead"
  && !B.isStage("prospect"));
t("and the touch kinds are the six it will accept", () =>
  B.TOUCH_KEYS.slice().sort().join(",") === "call,email,letter,note,text,visit"
  && !B.isTouchKind("voicemail"));

// ---------------------------------------------------------------------------
// The screen
// ---------------------------------------------------------------------------
const page = src("app/(app)/buying/page.tsx");
const route = src("app/api/buying/route.ts");
const board = src("components/BuyingBoard.tsx");

// 3,575 rows and PostgREST stops at 1,000 by default, so a list that counts
// what came back says "1,000 owners" and means it. The same shape as the
// server that was up and erroring reading as no server: the wrong number
// looks exactly like a number.
t("the number of owners is counted by the database, not by the rows that arrived", () =>
  /count:\s*"exact"/.test(page) && /count \?\? null/.test(page));
t("the county list is asked past the default thousand", () =>
  /\.select\("counties"\)\s*\n?\s*\.range\(0, \d{4,}\)/.test(page));
t("and the browse list is paged rather than fetched whole", () =>
  /\.range\(page \* PAGE, page \* PAGE \+ PAGE - 1\)/.test(page));

// `sites` is every parcel's address -- 5,300 characters for the biggest owner.
// It belongs to the one being opened, not to a list of fifty.
t("the list does not carry every parcel's address", () => {
  const cols = page.match(/const COLS = "([^"]*)"/);
  return Boolean(cols) && !/\bsites\b/.test(cols[1]);
});
t("and the one being opened reads it from the route", () =>
  /select\("key, sites/.test(route) && /sitesOf\(/.test(route));

// A control that looks like a filter and changes nothing is the Unread tab
// again. Asked of the filter itself, not of whether the word appears.
t("the stage filter narrows the working list", () => {
  const i = page.indexOf("const working: Row[]");
  return i > 0 && /\.filter\(\(r\) => !stage \|\| r\.lead\?\.stage === stage\)/
    .test(page.slice(i, i + 400));
});
t("every browse filter is applied and not merely read", () =>
  /if \(county\) browse = browse\.eq\("counties", county\)/.test(page)
  && /if \(strong\) browse = browse\.eq\("strong", true\)/.test(page)
  && /if \(oos\) browse = browse\.eq\("out_of_state", true\)/.test(page)
  && /if \(min > 0\) browse = browse\.gte\("parcels", min\)/.test(page)
  && /owner\.ilike\.%\$\{safe\}%,owner2\.ilike\.%\$\{safe\}%/.test(page));
t("changing a filter goes back to the first page", () => {
  const body = fnBody(board, "const go = (patch");
  // Page 4 of a list that just became twelve rows long is an empty screen
  // that reads as no results.
  return /page: ""/.test(body) && body.indexOf('page: ""') < body.indexOf("...patch");
});

// A failed read must not say "nobody". Three queries, three sentences.
t("a read that failed is said, not drawn as an empty list", () =>
  /leadErr \?/.test(page) && /workTrouble\.length \?/.test(page) && /browseErr \?/.test(page)
  && /problems=\{problems\}/.test(page));
t("and the touch log says so too", () =>
  /if \(tErr\) return NextResponse/.test(route));

// ---------------------------------------------------------------------------
// The route
// ---------------------------------------------------------------------------
// The row policy on mhp_touches requires by = auth.uid(); this route writes
// with the service role, which skips row policies, so the rule has to be kept
// here or the log records nobody as having made the call.
t("who made the call comes from the session, never from the request", () => {
  const body = fnBody(route, "export async function POST");
  return /by: me\.id/.test(body) && !/by: body\./.test(body) && !/body\.by\b/.test(body);
});
t("and the same for who changed the lead", () =>
  /updated_by: me\.id/.test(route) && !/updated_by: body\./.test(route));

// owner_key is deliberately not a foreign key, so nothing in the database
// refuses a key that stands for nobody -- and a lead filed against a mistyped
// key is one no screen will ever show again, which is indistinguishable from
// the save having failed.
t("a lead is refused against an owner the county list does not have", () => {
  const patch = fnBody(route, "export async function PATCH");
  const post = fnBody(route, "export async function POST");
  return /ownerExists\(db, key\)/.test(patch) && /ownerExists\(db, key\)/.test(post)
    && /status: 404/.test(patch) && /status: 404/.test(post);
});
t("and the check is a query, not a hope", () =>
  /from\("mhp_owners"\)\.select\("key"\)\.eq\("key", key\)/.test(route));

t("a stage the database would refuse is refused here, with the word in it", () => {
  const body = fnBody(route, "export async function PATCH");
  return /!isStage\(body\.stage\)/.test(body) && /not a stage: \$\{body\.stage\}/.test(body);
});
t("and a date that is not a date is refused rather than stored", () =>
  /DAY\.test\(d\)/.test(route) && /a date like 2027-01-15/.test(route));

t("only the desk may write, and a viewer is not offered the controls", () =>
  /me\?\.role !== "admin" && me\?\.role !== "office"/.test(route)
  && /canEdit=\{me\.role === "admin" \|\| me\.role === "office"\}/.test(page)
  && /canEdit \? \(/.test(board));

// Two links from one table to one target makes PostgREST refuse the WHOLE
// select, so the log would read as empty rather than as broken. mhp_touches
// has one link today; naming it costs nothing and survives the second.
t("the staff embed names its key", () =>
  /staff!mhp_touches_by_fkey\(full_name\)/.test(route));

// ---------------------------------------------------------------------------
// Nothing is cleared until the server says it took it
// ---------------------------------------------------------------------------
t("the call log clears only after the server says it took it", () => {
  const i = board.indexOf("const ok = await onCall(\"POST\"");
  if (i < 0) return false;
  const after = board.slice(i, i + 300);
  // Checked by POSITION, not by pattern: a regex for "clears after the fetch"
  // matches none of the ways that line can be written.
  return after.indexOf("if (ok)") > 0 && after.indexOf("setSaid(\"\")") > after.indexOf("if (ok)");
});
t("and a refusal is put on screen rather than swallowed", () => {
  const body = fnBody(board, "const call = useCallback");
  return /setProblem\(out\.error/.test(body) && /if \(!res \|\| !res\.ok\)/.test(body);
});
// A touch that went in while the date beside it did not is not a failed save.
// Saying it failed gets the same call logged twice.
t("a touch that saved with a date that did not is said as that", () =>
  /leadError/.test(route) && /out\.leadError/.test(board));

// ---------------------------------------------------------------------------
// Reachable
// ---------------------------------------------------------------------------
// The acquisitions tables sat in the schema for months with no screen. A
// screen with no link is the same thing one step further on.
t("Buying is on the header", () =>
  /\{ href: "\/buying", label: "Buying", who: "office" \}/.test(src("lib/nav.ts")));
t("and it is an area a person can be kept out of", () =>
  A.areaOf("/buying") === "acquisitions" && A.areaOf("/api/buying") === "acquisitions"
  && A.areaOf("/buyinglist") === null);

// ---------------------------------------------------------------------------
// The migration
// ---------------------------------------------------------------------------
const sql = readFileSync(join(here, "..", "..", "docs", "shared-line",
  "077-what-we-are-trying-to-buy.sql"), "utf8");
t("mhp_owners stops being readable with the key that is in the browser", () =>
  /alter table mhp_owners enable row level security/.test(sql)
  && /revoke all on mhp_owners from anon/.test(sql));
t("and stops being writable by anybody signed in", () =>
  /revoke insert, update, delete, truncate on mhp_owners from authenticated/.test(sql));
t("the owner key is made unique, since a lead is filed against it", () =>
  /create unique index if not exists mhp_owners_key_once on mhp_owners \(key\)/.test(sql));
t("and the file asks whether it worked rather than assuming", () =>
  /raise exception 'mhp_owners still has row level security turned off'/.test(sql)
  && /raise exception 'anon still holds/.test(sql)
  && /raise exception 'mhp_owners\.key is still not unique'/.test(sql));
t("a re-run cannot put back an area somebody has since been shown", () =>
  !/update staff set hidden_areas/.test(sql) && !/insert into staff/.test(sql));

console.log(results.join("\n"));
const bad = results.filter((r) => r.startsWith("FAIL")).length;
console.log(bad ? `\n${bad} failed` : "\nbuying holds");
process.exit(bad ? 1 : 0);
