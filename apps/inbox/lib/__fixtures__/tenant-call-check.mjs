/** Calling a tenant from the company number, through the real routes and a
 *  stand-in carrier. Started the same way as visit-flow-check.mjs.
 *  Run: node lib/__fixtures__/tenant-call-check.mjs */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
const B = "http://127.0.0.1:3100", S = "http://127.0.0.1:54321", DB = `${S}/rest/v1`;
const { TWILIO_AUTH_TOKEN: TOKEN, FAKE_TWILIO_LOG: LOG } = process.env;
if (!TOKEN || !LOG || !(await fetch(`${B}/login`).catch(() => null))) {
  console.log("NOT RUN: no server with the fake carrier. See visit-flow-check.mjs."); process.exit(1); }
const twilio = createRequire(import.meta.url)("twilio");
await fetch(`${S}/__reset`);
const rest = async (path, method = "GET", body) => (await fetch(`${DB}/${path}`, { method,
  headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) })).json();
const log = () => (existsSync(LOG) ? readFileSync(LOG, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const hook = async (url, params, token = TOKEN) => { const r = await fetch(url, { method: "POST", body: new URLSearchParams(params),
  headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": twilio.getExpectedTwilioSignature(token, url, params) } });
  return { status: r.status, xml: await r.text() }; };
const action = (xml) => /action="([^"]+)"/.exec(xml)?.[1].replace(/&amp;/g, "&");
const out = []; const t = (n, ok, got) => out.push(`${ok ? "  ok " : "FAIL "} ${n}${ok ? "" : ` (got ${JSON.stringify(got)})`}`);
const LINE = "+12525550100", OWEN = "+12525550177", NORA = "+19105550114", token = "e".repeat(40);
await rest("work_orders?id=eq.w10", "PATCH", { assigned_vendor: "vn3", status: "assigned" });
writeFileSync(LOG, "");
const press = (tok, jobId) => fetch(`${B}/api/jobs/link/${tok}/call`, { method: "POST",
  headers: { "content-type": "application/json" }, body: JSON.stringify({ jobId }) });
t("a stranger's link and somebody else's work order are refused, and no phone rings",
  (await press("f".repeat(40), "w10")).status === 404 && (await press(token, "w3")).status === 404 && !log().length, log());
const r = await press(token, "w10"), said = await r.json();
const rang = log();
t("the person's own phone rings, not the tenant's", r.status === 200 && rang.length === 1 && rang[0].to === OWEN, [r.status, said, rang]);
t("neither the answer nor the page has the tenant's number", !JSON.stringify(said).includes("0114")
  && !(await (await fetch(`${B}/jobs/${token}`)).text()).includes("555-0114"));
const url = rang[0]?.url;
if (url) {
  t("a webhook the carrier did not sign is refused", (await hook(url, {}, "0".repeat(32))).status === 403);
  const a = await hook(url, {});
  if (process.env.SHOW) console.log(url, a);
  t("they are asked to press 1, and nobody is dialled yet", /Press 1 to call Nora/.test(a.xml) && !/<Dial/.test(a.xml), a);
  t("a voicemail that presses nothing never reaches the tenant", /<Hangup\/>/.test(a.xml) && !/<Dial/.test((await hook(action(a.xml), { Digits: "5" })).xml));
  const b = await hook(action(a.xml), { Digits: "1" });
  t("then the tenant is dialled, and sees the company number", b.xml.includes(`callerId="${LINE}"`) && b.xml.includes(`<Number>${NORA}</Number>`), b);
  const end = action(b.xml);
  await hook(end, { DialCallStatus: "completed", DialCallDuration: "125" }); await hook(end, { DialCallStatus: "completed", DialCallDuration: "125" });
  const lines = (await rest("work_order_events?work_order_id=eq.w10")).filter((e) => / call |^Call /.test(e.body));
  t("the history says who called and how it ended, once", lines.filter((e) => /Owen Pratt started a call to Nora/.test(e.body)).length === 1
    && lines.filter((e) => /^Call from Owen Pratt to Nora ended after 2 min/.test(e.body)).length === 1, lines.map((e) => e.body));
}
await rest("contacts?id=eq.vn3", "PATCH", { phone: "+12525550999" });
const bad = await press(token, "w10");
const why = await bad.json();
t("a call that did not start says so", bad.status === 409 && /did not start/.test(why.error), [bad.status, why, log().at(-1)]);
await fetch(`${S}/__reset`);
console.log(out.join("\n"));
const n = out.filter((l) => l.startsWith("FAIL")).length;
console.log(n ? `\n${n} failed` : `\nall ${out.length} passed`);
process.exit(n ? 1 : 0);
