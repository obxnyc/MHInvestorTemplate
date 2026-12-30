/** A visit, from the reminder to a new time, through the real routes.
 *
 *  Needs the stand-in database and a build started with the fake carrier:
 *    TWILIO_ACCOUNT_SID=ACx TWILIO_AUTH_TOKEN=<32 hex> CRON_SECRET=<any>
 *    FAKE_TWILIO_LOG=/tmp/texts.log NODE_OPTIONS="--require <this dir>/fake-twilio.cjs"
 *    npx next start -p 3100
 *  and the same variables here.
 *  Run: node lib/__fixtures__/visit-flow-check.mjs */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";

const B = "http://127.0.0.1:3100", DB = "http://127.0.0.1:54321/rest/v1";
const { TWILIO_AUTH_TOKEN: TOKEN, CRON_SECRET: CRON, FAKE_TWILIO_LOG: LOG } = process.env;
if (!TOKEN || !CRON || !LOG || !(await fetch(`${B}/login`).catch(() => null))) {
  console.log("NOT RUN: no server with the fake carrier. See the top of this file.");
  process.exit(1);
}
const twilio = createRequire(import.meta.url)("twilio");
const rest = async (path, method = "GET", body) => (await fetch(`${DB}/${path}`, { method,
  headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) })).json();
const job = async (id) => (await rest(`work_orders?id=eq.${id}`))[0];
const ask = async (id) => (await rest(`visit_requests?work_order_id=eq.${id}`))[0];
const texts = () => (existsSync(LOG) ? readFileSync(LOG, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const fresh = () => writeFileSync(LOG, "");
const wake = () => fetch(`${B}/api/cron/visit-reminders`, { headers: { authorization: `Bearer ${CRON}` } }).then((r) => r.json());
let n = 0;
const inbound = async (from, body, extra = {}) => {
  const params = { MessageSid: `SMin${Date.now()}${n++}`, From: from, To: "+12525550100", Body: body, NumMedia: "0", ...extra };
  const url = `${B}/api/twilio/sms`;
  const sign = twilio.getExpectedTwilioSignature;
  const res = await fetch(url, { method: "POST", body: new URLSearchParams(params), headers: {
    "content-type": "application/x-www-form-urlencoded",
    "x-twilio-signature": sign(TOKEN, url, params) } });
  if (!res.ok) throw new Error(`inbound ${res.status} ${await res.text()}`);
  await new Promise((r) => setTimeout(r, 1200)); // it is handled after the reply
};
const post = async (path, body) => {
  const r = await fetch(`${B}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, ...(await r.json()) };
};

const out = [];
const t = (name, ok, got) => out.push(`${ok ? "  ok " : "FAIL "} ${name}${ok || got === undefined ? "" : ` (got ${JSON.stringify(got)})`}`);
const NORA = "+19105550114", THEO = "+12525550161", OWEN = "+12525550177";
const T_THEO = (await rest("contacts?id=eq.vn1"))[0].jobs_token, T_OWEN = "e".repeat(40);
const inMin = (m) => new Date(Date.now() + m * 60e3).toISOString();
/* w2 is Nora's sink, w10 her smoke detector. Two visits, two sets of people. */
const visit = (id, at, who) => rest(`work_orders?id=eq.${id}`, "PATCH",
  { scheduled_for: at, status: "scheduled", assigned_vendor: who, visit_reminders: true });

// --- the reminder ---
fresh();
await rest("work_order_helpers", "POST", { work_order_id: "w10", contact_id: "vn1", staff_id: null });
await visit("w2", null, "vn2");
await visit("w10", inMin(60), "vn3");
await wake();
t("an hour before, nobody is texted", texts().length === 0, texts());
await visit("w10", inMin(40), "vn3");
const [a, b] = await Promise.all([wake(), wake()]);
let sent = texts();
t("the tenant and both people going are each texted once, on two wakes at once",
  sent.length === 3 && [NORA, THEO, OWEN].every((p) => sent.filter((x) => x.to === p).length === 1), [a, b, sent]);
t("the tenant is told who, where and today, and asked for a number",
  /Owen and Theo are scheduled to be at 211 Juniper Ct today at .*Tap here to answer: http\S+\/visit\/[\w-]{32,}\nOr reply 1 to confirm, or 2 to cancel/s.test(sent.find((x) => x.to === NORA)?.body), sent);
t("the person going is told the tenant's name and number",
  /scheduled at 211 Juniper Ct today at .*Nora has NOT confirmed\. Please call before you go, from this link/.test(sent.find((x) => x.to === OWEN)?.body), sent);
await wake();
t("and never again for that visit", texts().length === 3);

// --- an answer that is not one ---
fresh();
await inbound(NORA, "What are they coming to do?");
t("a question is left for a person", texts().length === 0 && (await job("w10")).scheduled_for, texts());

// --- 1 ---
await inbound(NORA, "1");
t("1 confirms and changes nothing else", /Your visit is confirmed/.test(texts()[0]?.body) && (await job("w10")).scheduled_for && (await ask("w10")).confirmed, texts());

// --- 2, with another visit open that they were not asked about ---
fresh();
await visit("w2", inMin(3000), "vn2");
await inbound(NORA, "2");
sent = texts();
t("2 takes that visit off the schedule and no other", !(await job("w10")).scheduled_for && (await job("w2")).scheduled_for, [await job("w10"), await job("w2")]);
t("everybody going is told it is off", [THEO, OWEN].every((p) => sent.some((x) => x.to === p && /is off\. Please do not go/.test(x.body))), sent);
t("the tenant is asked why, once", sent.filter((x) => x.to === NORA).length === 1 && /1 if the issue no longer exists/.test(sent.find((x) => x.to === NORA).body), sent);
await wake();
t("a cancelled visit is not reminded", texts().length === 3, texts());

// --- another time ---
fresh();
await inbound(NORA, "2");
const link = /\/visit\/([\w-]+)/.exec(texts()[0]?.body ?? "")?.[1];
t("2 again sends the link to choose a window", Boolean(link) && texts().length === 1, texts());
t("the person going cannot book their own time over it",
  (await post(`/api/jobs/link/${T_OWEN}/schedule`, { jobId: "w10", when: inMin(2000) })).status === 409);
const page = await (await fetch(`${B}/visit/${link}`)).text();
t("the tenant's page opens without signing in", /Choose a time/.test(page) && /211 Juniper Ct/.test(page));
t("a made-up window is refused", (await post(`/api/visit/${link}`, { from: inMin(1500) })).status === 409);
const windows = [...page.matchAll(/"?from\\?":\\?"([^"\\]+)/g)].map((m) => m[1]);
fresh();
const first = await post(`/api/visit/${link}`, { from: windows[0] });
sent = texts();
t("choosing one schedules nothing", first.ok && !(await job("w10")).scheduled_for && (await ask("w10")).step === "proposed", first);
t("both people going are asked to confirm, each by their own link",
  sent.length === 2 && sent.find((x) => x.to === OWEN)?.body.includes(T_OWEN) && !sent.find((x) => x.to === THEO)?.body.includes(T_OWEN), sent);

// --- declined, then confirmed ---
fresh();
t("somebody not on the work order cannot answer",
  (await post(`/api/jobs/link/${"f".repeat(40)}/window`, { jobId: "w10", ok: true, from: windows[0] })).status === 404);
await post(`/api/jobs/link/${T_OWEN}/window`, { jobId: "w10", ok: false, from: windows[0] });
t("declined, the tenant is asked for another", /cannot make .*another window/s.test(texts()[0]?.body) && !(await job("w10")).scheduled_for, texts());
t("and the declined one is not offered again", !(await (await fetch(`${B}/visit/${link}`)).text()).includes(windows[0]));
await post(`/api/visit/${link}`, { from: windows[1] });
t("an answer to a window since changed is refused",
  (await post(`/api/jobs/link/${T_OWEN}/window`, { jobId: "w10", ok: true, from: windows[0] })).status === 409);
fresh();
const both = await Promise.all([T_OWEN, T_THEO].filter(Boolean).map((k) =>
  post(`/api/jobs/link/${k}/window`, { jobId: "w10", ok: true, from: windows[1] })));
const w = await job("w10");
sent = texts();
t("confirmed, it is scheduled for the whole window", Date.parse(w.scheduled_for) === Date.parse(windows[1])
  && Date.parse(w.visit_ends_at) - Date.parse(w.scheduled_for) === 5 * 3600e3 && w.status === "scheduled", w);
t("two people confirming at once text the tenant once", sent.filter((x) => x.to === NORA).length === 1
  && /^Confirmed: Owen and Theo will arrive at 211 Juniper Ct on .* between .* and /.test(sent.find((x) => x.to === NORA).body), [both, sent]);

// --- the other two answers, and the words a carrier keeps for itself ---
const again = async (reply, extra) => {
  await visit("w10", inMin(20 + n), "vn3"); await wake(); fresh(); await inbound(NORA, reply, extra);
};
await again("2"); fresh(); await inbound(NORA, "1");
t("the issue is gone: the office closes it, the app does not", (await ask("w10")).step === "gone" && (await job("w10")).status === "assigned", await job("w10"));
await again("2"); await inbound(NORA, "3");
t("something else goes to the office", (await ask("w10")).step === "other");
await again("CANCEL", { OptOutType: "STOP" });
t("CANCEL still calls the visit off, and the tenant who is now blocked is not texted",
  !(await job("w10")).scheduled_for && !texts().some((x) => x.to === NORA) && texts().some((x) => x.to === OWEN) && (await ask("w10")).step === "other", texts());
fresh(); await inbound(NORA, "2");
t("a stray number with nothing asked does nothing", texts().length === 0 && (await job("w2")).scheduled_for, texts());

// --- tapped, not typed ---
const tomorrow = () => { const d = new Date(Date.now() + 26 * 3600e3); d.setMinutes(n++ % 60, 0, 0); return d.toISOString(); };
const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();
const put = async (at, patch) => { await visit("w10", at, "vn3");
  await rest("visit_requests?work_order_id=eq.w10", "PATCH", { step: "confirm", visit_at: at, confirmed: false, asked_at: ago(3), ...patch }); };
const key = (await ask("w10")).token;
const tap = (body) => post(`/api/visit/${key}`, body);
let at = tomorrow();
await put(at, {}); fresh();
await fetch(`${B}/visit/${key}`); const opened = await ask("w10");
t("opening the link answers nothing", !opened.confirmed && opened.step === "confirm" && (await job("w10")).scheduled_for === at && texts().length === 0, opened);
t("a tap about a visit that has moved is refused", (await tap({ answer: "gone", visit: tomorrow() })).status === 409 && (await job("w10")).scheduled_for === at);
await tap({ answer: "yes", visit: at });
t("yes confirms it", (await ask("w10")).confirmed && (await job("w10")).scheduled_for === at);
await Promise.all([tap({ answer: "window", visit: at }), tap({ answer: "window", visit: at })]);
t("another time cancels it, and two taps tell each person once", !(await job("w10")).scheduled_for && (await ask("w10")).step === "window"
  && [THEO, OWEN].every((p) => texts().filter((x) => x.to === p).length === 1) && !texts().some((x) => x.to === NORA), texts());
at = tomorrow(); await put(at, {}); fresh();
await tap({ answer: "gone", visit: at });
t("the problem is fixed", (await ask("w10")).step === "gone" && (await job("w10")).status === "assigned");
await tap({ answer: "window", visit: null });
t("and a wrong tap can still ask for a time", (await ask("w10")).step === "window");

// --- no answer ---
const tick = () => fetch(`${B}/api/cron/clock-texts`, { headers: { authorization: `Bearer ${CRON}` } }).then((r) => r.json());
const hour = Number(new Date().toLocaleString("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }));
const daytime = hour >= 8 && hour < 20;
await rest("visit_requests?work_order_id=eq.w10", "PATCH", { asked_at: ago(1) }); fresh(); await tick();
t("an hour without an answer texts nobody", texts().length === 0, texts());
at = tomorrow(); await put(at, {}); fresh(); await Promise.all([tick(), tick()]);
if (daytime) {
  t("after two hours both people going are asked to call, once, and the tenant is not texted",
    [THEO, OWEN].every((p) => texts().filter((x) => x.to === p && /Nora has not answered .*call Nora from this link/.test(x.body)).length === 1) && texts().length === 2, texts());
  t("each by their own link", texts().find((x) => x.to === OWEN)?.body.includes(T_OWEN) && !texts().find((x) => x.to === THEO)?.body.includes(T_OWEN));
  await tick(); t("and not again", texts().length === 2);
} else t("at night nobody is texted", texts().length === 0, texts());
await put(tomorrow(), { confirmed: true }); fresh(); await tick();
t("a visit somebody confirmed is not chased", texts().length === 0, texts());

// --- what came of the call ---
const called = (who, body) => post(`/api/jobs/link/${who}/called`, { jobId: "w10", ...body });
at = tomorrow(); await put(at, {}); await rest("work_orders?id=eq.w10", "PATCH", { visit_reminders: false }); fresh();
t("somebody not on it cannot record a call", (await called("f".repeat(40), { result: "yes", seen: at })).status === 404);
const no = await called(T_OWEN, { result: "none", seen: at });
t("no answer leaves the visit on and not confirmed", no.ok && (await job("w10")).scheduled_for === at && !(await ask("w10")).confirmed, no);
t("a call about a visit that has moved is refused", (await called(T_OWEN, { result: "yes", seen: tomorrow() })).status === 409);
const yes = await called(T_OWEN, { result: "yes", seen: at });
t("they confirmed: recorded, and the reminders are on again", yes.ok && (await ask("w10")).confirmed && (await job("w10")).visit_reminders === true && texts().length === 0, yes);
const said = (await rest("work_order_events?work_order_id=eq.w10")).map((e) => `${e.who_name}: ${e.body}`);
t("who spoke to them is written down", said.some((x) => /^(.+): \1 spoke to Nora, who confirmed the visit on/.test(x)), said.slice(-3));
const next = tomorrow(); fresh();
const moved = await called(T_OWEN, { result: "time", seen: at, when: next });
sent = texts();
t("another time agreed on the call is scheduled and confirmed", moved.ok && (await job("w10")).scheduled_for === next && (await ask("w10")).confirmed
  && Date.parse((await ask("w10")).visit_at) === Date.parse(next), [moved, await ask("w10")]);
t("the tenant and the other person are told, and not the one who called", sent.filter((x) => x.to === NORA && /^Confirmed: /.test(x.body)).length === 1
  && sent.filter((x) => x.to === THEO).length === 1 && !sent.some((x) => x.to === OWEN), sent);
fresh(); await called(T_OWEN, { result: "other", seen: next });
t("they want to cancel: off the schedule, and the other person is told", !(await job("w10")).scheduled_for && (await ask("w10")).step === "other"
  && texts().length === 1 && texts()[0].to === THEO, texts());

// --- turned off, and nobody to send ---
await rest("work_orders?id=eq.w10", "PATCH", { scheduled_for: inMin(39), status: "scheduled", visit_reminders: false });
fresh(); await wake();
t("reminders turned off are off", texts().length === 0, texts());
t("the schedule's address refuses a stranger", (await fetch(`${B}/api/cron/visit-reminders`)).status === 401);

console.log(out.join("\n"));
const bad = out.filter((x) => x.startsWith("FAIL")).length;
console.log(bad ? `\n${bad} FAILED` : `\nall ${out.length} passed`);
process.exit(bad ? 1 : 0);
