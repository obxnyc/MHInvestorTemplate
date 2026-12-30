/** The sign-in page, in a real browser, with a stand-in for Supabase's auth.
 *  Run:  npx next start -p 3100   then   node lib/__fixtures__/signin-check.mjs
 *
 *  30 December 2026: an emailed sign-in link was spent, twice, and an empty
 *  sign-in form came up. Nothing read the code on the address. */
import { createRequire } from "node:module";
const BASE = process.env.PHONE_CHECK_BASE ?? "http://127.0.0.1:3100";
let chromium;
for (const w of ["playwright", "playwright-core"]) {
  try { chromium = createRequire(import.meta.url)(w).chromium; break; } catch { /* next */ }
}
if (!chromium) { console.log("skipped: no playwright here."); process.exit(0); }
try { const r = await fetch(`${BASE}/login`); if (!r.ok) throw Object.assign(new Error(`/login answered ${r.status}`), { up: true }); }
catch (e) { console.log(e.up ? `FAIL ${e.message}` : `skipped: nothing is serving ${BASE}.`); process.exit(e.up ? 1 : 0); }

const UID = "11111111-1111-4111-8111-111111111111";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 3600;
const user = { id: UID, aud: "authenticated", role: "authenticated", email: "sam@x.com", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const session = { access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: UID, exp, role: "authenticated" })}.x`,
  token_type: "bearer", expires_in: 3600, expires_at: exp, refresh_token: "r", user };
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*" };

const browser = await chromium.launch({ args: ["--no-sandbox"] });
/** One visitor. `staff` is what the staff table says about them. */
async function visit({ staff = [{ id: UID }], limited = false } = {}) {
  const page = await (await browser.newContext()).newPage();
  const seen = { otp: null, exchanged: 0, home: false };
  await page.route(/\/(auth|rest)\/v1\//, async (route) => {
    const r = route.request(), u = new URL(r.url());
    const json = (status, body) => route.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(body) });
    if (r.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    if (/\/(otp|recover)$/.test(u.pathname)) {
      seen.otp = JSON.parse(r.postData() || "{}");
      return limited ? json(429, { code: "over_email_send_rate_limit", msg: "email rate limit exceeded" }) : json(200, {});
    }
    if (u.pathname.endsWith("/token")) { if (u.searchParams.get("grant_type") === "pkce") seen.exchanged++; return json(200, session); }
    if (u.pathname.endsWith("/user")) return json(200, user);
    if (u.pathname.endsWith("/logout")) return route.fulfill({ status: 204, headers: cors });
    if (u.pathname.endsWith("/staff")) return json(200, staff);
    return json(200, []);
  });
  // Where a signed-in person is sent; the app itself is not what is asked here.
  await page.route((u) => u.pathname === "/", (route) => { seen.home = true; return route.fulfill({ contentType: "text/html", body: "<h1>in</h1>" }); });
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  return { page, seen };
}
const askLink = async (page) => {
  await page.getByRole("button", { name: "Email me a link" }).click();
  await page.locator("#e2").fill("sam@x.com");
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.waitForTimeout(500);
};
const said = (page) => page.locator("p.error").textContent({ timeout: 5000 }).catch(() => "");

const checks = [];
const t = async (name, fn) => { try { checks.push([name, !!(await fn())]); } catch (e) { checks.push([`${name} (threw ${e.message.split("\n")[0]})`, false]); } };

await t("the emailed link signs you in", async () => {
  const { page, seen } = await visit(); await askLink(page);
  await page.goto(`${BASE}/login?code=abc`); await page.getByText("in", { exact: true }).waitFor({ timeout: 5000 });
  return seen.exchanged === 1 && seen.home; });
await t("asking for a link never makes an account", async () => {
  const { page, seen } = await visit(); await askLink(page); return seen.otp?.create_user === false; });
await t("a sign-in with no staff row is told so, and not sent in", async () => {
  const { page, seen } = await visit({ staff: [] }); await askLink(page);
  await page.goto(`${BASE}/login?code=abc`); const m = await said(page);
  return /added you as staff/.test(m) && !seen.home; });
await t("the same with a password", async () => {
  const { page, seen } = await visit({ staff: [] });
  await page.locator("#e").fill("sam@x.com"); await page.locator("#p").fill("x"); await page.getByRole("button", { name: "Sign in", exact: true }).click();
  return /added you as staff/.test(await said(page)) && !seen.home; });
await t("a password still signs staff in", async () => {
  const { page, seen } = await visit();
  await page.locator("#e").fill("sam@x.com"); await page.locator("#p").fill("x"); await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByText("in", { exact: true }).waitFor({ timeout: 5000 }); return seen.home; });
await t("a link from another browser says why", async () => {
  const { page, seen } = await visit(); await page.goto(`${BASE}/login?code=abc`);
  return /different browser/.test(await said(page)) && !seen.home; });
await t("an expired link says so", async () => {
  const { page } = await visit(); await page.goto(`${BASE}/login?error=access_denied&error_code=otp_expired`);
  return /expired/.test(await said(page)); });
await t("the email limit is said without naming our suppliers", async () => {
  const { page } = await visit({ limited: true });
  await page.getByRole("button", { name: "Forgot password?" }).click(); await page.locator("#e2").fill("sam@x.com");
  await page.getByRole("button", { name: "Email me a link to set it" }).click();
  const m = await said(page);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  return /call the office/.test(m) && !/supabase|postmark|smtp|database/i.test(m); });

await browser.close();
const bad = checks.filter(([, ok]) => !ok);
for (const [n, ok] of checks) console.log(ok ? "  ok  " : "  FAIL", n);
console.log(`${checks.length - bad.length}/${checks.length}`);
process.exit(bad.length ? 1 : 0);
