/** What maintenance staff are shown, against the office, from the real app.
 *  Run:  node lib/__fixtures__/stub-supabase.mjs &  npx next start -p 3100 &
 *        node lib/__fixtures__/maintenance-staff-check.mjs
 *
 *  The owner, 30 December 2026: an employee sees every open work order and
 *  scopes projects, and is shown nothing about invoices. */
const BASE = process.env.PHONE_CHECK_BASE ?? "http://127.0.0.1:3100";
const STUB = process.env.STUB_BASE ?? "http://127.0.0.1:54321";
try { await fetch(`${STUB}/__reset`); await fetch(`${BASE}/login`); }
catch { console.log("skipped: the stand-in and the app are not both running."); process.exit(0); }

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const cookie = (id) => {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const s = { access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: id, aud: "authenticated", role: "authenticated", exp })}.x`,
    token_type: "bearer", expires_in: 3600, expires_at: exp, refresh_token: "r", user: { id, aud: "authenticated", role: "authenticated" } };
  return `sb-127-auth-token=base64-${b64(s)}`;
};
const OFFICE = cookie("55555555-5555-5555-5555-555555555555"), TECH = cookie("66666666-6666-4666-8666-666666666666"),
  CREW = cookie("11111111-1111-1111-1111-111111111111");
const ask = (who, path, method = "GET", body) => fetch(`${BASE}${path}`, { method, redirect: "manual",
  headers: { cookie: who, "content-type": "application/json" }, body: body && JSON.stringify(body) });

const checks = [];
const t = async (name, fn) => { let ok = false, why = "";
  try { ok = Boolean(await fn()); } catch (e) { why = ` (threw: ${e.message})`; } checks.push([name + why, ok]); };

const office = await (await ask(OFFICE, "/api/maintenance")).json();
const tech = await (await ask(TECH, "/api/maintenance")).json();
await t("the office's answer has a cost and an invoice number in it, or this proves nothing", () =>
  office.jobs.some((j) => j.costCents) && office.jobs.some((j) => j.invoiceRef));
await t("maintenance staff get every work order the office gets", () =>
  tech.jobs.length > 1 && tech.jobs.map((j) => j.id).sort().join() === office.jobs.map((j) => j.id).sort().join());
await t("with no cost and no invoice number on any", () => tech.jobs.every((j) => j.costCents === null && j.invoiceRef === null));
await t("they work on them, as maintenance staff and not as the office", () => tech.canEdit && tech.office === false && office.office && tech.me);
await t("and are never handed a tenant's number", () => office.jobs.some((j) => j.tenant?.tel)
  && tech.jobs.every((j) => !j.tenant?.tel && !j.tenant?.phone && !j.reach.to) && tech.jobs.some((j) => j.canCall));
await t("a work order opens with what the tenant said, without the vendors' threads", async () => {
  const rows = await Promise.all(tech.jobs.map(async (j) => [
    await (await ask(OFFICE, `/api/jobs/${j.id}`)).json(), await (await ask(TECH, `/api/jobs/${j.id}`)).json()]));
  return rows.some(([o, x]) => o.tenantSaid.length && x.tenantSaid.length) && rows.every(([, x]) => Array.isArray(x.events)
    && x.vendors.every((v) => !v.said.length && !v.thread)); });
const step = (who, id, body) => ask(who, `/api/jobs/${id}/step`, "POST", body);
const row = async (path) => (await fetch(`${STUB}/rest/v1/${path}`)).json();
const free = tech.jobs.find((j) => !j.who && !["done", "cancelled"].includes(j.status));
await t("they pick one up under their own name, once, and it is written down", async () => {
  const one = await step(TECH, free.id, { action: "pickup" }), two = await step(TECH, free.id, { action: "pickup" });
  const w = (await row(`work_orders?id=eq.${free.id}`))[0], log = await row(`work_order_events?work_order_id=eq.${free.id}`);
  return one.status === 200 && two.status === 409 && w.assigned_tech === "66666666-6666-4666-8666-666666666666"
    && log.some((e) => e.body === "Picked up by Lee Marsh" && e.who_name === "Lee Marsh"); });
await t("they hand it to somebody else, and it says from whom to whom", async () => {
  const r = await step(TECH, free.id, { action: "assign", toKind: "contact", toId: "vn3", tell: "told" });
  const log = await row(`work_order_events?work_order_id=eq.${free.id}`);
  return r.status === 200 && log.some((e) => e.body === "Reassigned from Lee Marsh to Owen Pratt" && e.who_name === "Lee Marsh"); });
await t("somebody also on file as an Employee picks up as the Employee, who gets the reminders", async () => {
  await fetch(`${STUB}/rest/v1/contacts`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ id: "vn9", phone: "+12525550188", full_name: "Lee Marsh", party: "tech", company: null, preferred: false, insured_until: null, jobs_token: null, jobs_seen_at: null, vendor_trades: [], vendor_markets: [] }) });
  await fetch(`${STUB}/rest/v1/work_orders?id=eq.${free.id}`, { method: "PATCH", headers: { "content-type": "application/json" },
    body: JSON.stringify({ assigned_vendor: null, assigned_tech: null, status: "new" }) });
  const r = await step(TECH, free.id, { action: "pickup" });
  return r.status === 200 && (await row(`work_orders?id=eq.${free.id}`))[0].assigned_vendor === "vn9"; });
await t("they cannot cancel, reopen, reword or price one", async () => {
  const no = await Promise.all([{ action: "cancel", note: "gone" }, { action: "reopen" }, { action: "title", title: "New words" },
    { action: "done", note: "It is all finished", costCents: 100 }].map((b) => step(TECH, free.id, b)));
  return no.every((r) => r.status === 403) && (await ask(TECH, `/api/jobs/${free.id}`, "PATCH", { costCents: 1 })).status === 403; });
await t("crew do none of it", async () => (await step(CREW, free.id, { action: "pickup" })).status === 403
  && (await ask(CREW, `/api/jobs/${free.id}/call`, "POST")).status === 403);
/* Somebody else's thread is refused by the row policies, which the stand-in does not have. */
await t("they write to a tenant from that tenant's work order, and it is in the history", async () => {
  const w2 = (await row("work_orders?id=eq.w2"))[0];
  const good = await ask(TECH, `/api/conversations/${w2.conversation_id}/reply`, "POST", { body: "On my way", jobId: "w2" });
  return good.status === 200 && (await row("work_order_events?work_order_id=eq.w2"))
    .some((e) => e.kind === "tenant_told" && e.body === "On my way" && e.who_name === "Lee Marsh"); });
await t("the old list with costs on it is the office's", async () =>
  (await ask(TECH, "/api/jobs")).status === 403 && (await ask(OFFICE, "/api/jobs")).status === 200);
await t("the Maintenance page opens for them and not for crew", async () =>
  (await ask(TECH, "/jobs")).status === 200 && (await ask(CREW, "/jobs")).status === 307
  && (await ask(CREW, "/api/maintenance")).status === 403);
await t("their Home says nothing of invoices or money paid, the office's does", async () => {
  const [o, x] = await Promise.all([OFFICE, TECH].map(async (w) => (await ask(w, "/home")).text()));
  return /Outstanding invoices/.test(o) && /Paid to trades/.test(o) && /Open maintenance/.test(x)
    && !/invoice/i.test(x.replace(/<script[\s\S]*?<\/script>/g, "")) && !/Paid to trades/.test(x); });
await t("they write a line of scope; crew cannot; an empty one is refused", async () => {
  const at = "/api/projects/pr1/scope", line = { description: "Replace steps", qty: "2" };
  return (await ask(TECH, at, "POST", line)).status === 200 && (await ask(CREW, at, "POST", line)).status === 403
    && (await ask(TECH, at, "POST", { description: " " })).status === 400
    && (await ask(TECH, at, "POST", { ...line, qty: "two" })).status === 400; });
await t("they start a project; crew cannot", async () => {
  const props = await (await fetch(`${STUB}/rest/v1/properties?select=id`)).json();
  const body = { template: "turn", propertyId: props[0].id };
  const mine = await ask(TECH, "/api/projects", "POST", body);
  return mine.status === 200 && (await ask(CREW, "/api/projects", "POST", body)).status === 403; });
await t("they cannot set a budget or approve", async () =>
  (await ask(TECH, "/api/projects/pr1", "PATCH", { action: "stage", stage: "approved" })).status !== 200
  && (await ask(TECH, "/api/projects/pr1", "PATCH", { action: "details", budgetDollars: 5 })).status !== 200);

await t("they are not shown a project's budget, the office is", async () => {
  const read = async (w) => [(await (await ask(w, "/api/projects")).json()).projects.find((p) => p.id === "pr1").budget_cents,
    (await (await ask(w, "/api/projects/pr1")).json()).project.budget_cents];
  return (await read(OFFICE)).join() === "850000,850000" && (await read(TECH)).every((b) => b === null); });

await fetch(`${STUB}/__reset`);
const bad = checks.filter(([, ok]) => !ok);
for (const [n, ok] of checks) console.log(ok ? "  ok  " : "  FAIL", n);
console.log(`${checks.length - bad.length}/${checks.length}`);
process.exit(bad.length ? 1 : 0);
