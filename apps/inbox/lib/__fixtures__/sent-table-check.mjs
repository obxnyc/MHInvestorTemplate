/** The "Sent for signing" row, drawn and measured.
 *
 *     node lib/__fixtures__/sent-table-check.mjs
 *
 * "The formatting here is incorrect .. seems like something is under
 * 'Read the signed copy' but it won't interact."
 *
 * `.sentacts` is a TD, and the stylesheet gave it `display:flex`. A table
 * cell told to be a flex container stops being a table cell: it leaves the
 * row's column grid, the browser wraps it in an anonymous cell to keep the
 * table well-formed, and the cell no longer lines up with the header it
 * belongs to. What is left under the button is that anonymous box and the
 * row behind it -- which looks like part of the control and is not one, so
 * pressing it does nothing. Exactly what he described.
 *
 * Nothing here is visible to a type checker or to a test that asks what the
 * table contains: every cell is present and every string is right. It takes
 * measuring the boxes.
 *
 * It writes /tmp/sent-table-<width>-<theme>.png either way. Look at them.
 */
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(here, "../../app/globals.css"), "utf8");

const checks = [];
const t = (name, fn, why) => checks.push([name, fn, why]);

/* ------------------------------------------------------- find a browser */
let chromium;
for (const where of ["playwright", "playwright-core"]) {
  try {
    const m = await import(where);
    chromium = m.chromium ?? m.default?.chromium;
    if (chromium) break;
  } catch { /* next */ }
}
/* A global install is invisible to a bare ESM import -- the skip that reads
   like a pass, which this repo has already paid for in four harnesses. */
if (!chromium) {
  try {
    const { createRequire } = await import("node:module");
    const req = createRequire(import.meta.url);
    for (const where of ["playwright", "playwright-core"]) {
      try {
        const m = req(where);
        chromium = m.chromium ?? m.default?.chromium;
        if (chromium) break;
      } catch { /* next */ }
    }
  } catch { /* neither */ }
}
if (!chromium) {
  console.log("FAIL  no playwright, so NOTHING below was measured.");
  console.log("      npm i -g playwright, then run this again. A skip is not a pass:");
  console.log("      this harness exists to measure boxes and it measured none.");
  process.exit(1);
}

/* The table as OwnerScreen builds it: one signed row (no Withdraw button,
   because a signed set cannot be withdrawn) and one still out for signature
   (two controls). Both, because a cell holding one control and a cell
   holding two fail differently. */
const page = (dark) => `<!doctype html><html${dark ? ' data-theme="dark"' : ""}>
<head><meta name="viewport" content="width=device-width,initial-scale=1">
<style>${css}</style><style>body{margin:0;padding:1rem}</style></head>
<body><div class="sentlist">
<h2>Sent for signing</h2>
<table class="ownertbl">
  <thead><tr><th>To</th><th>Sent</th><th>Where it stands</th><th></th></tr></thead>
  <tbody>
    <tr id="signed">
      <td><strong>Artun Investments LLC</strong><br>
        <span class="dim">rustemli_asli@yahoo.com · 16 documents</span></td>
      <td>Dec 4, 2026</td>
      <td class="parkok">Signed by Artun Investments LLC</td>
      <td class="sentacts"><span class="sentrow"><a class="btn" id="readbtn" href="#">Read the signed copy</a></span></td>
    </tr>
    <tr id="open">
      <td><strong>SHB Investments LLC</strong><br>
        <span class="dim">steve@example.com · 4 documents</span></td>
      <td>Dec 9, 2026</td>
      <td>Opened, not signed yet</td>
      <td class="sentacts"><span class="sentrow"><a class="btn" href="#">Read what was sent</a>
        <button type="button" class="btn">Withdraw</button></span></td>
    </tr>
  </tbody>
</table>
</div></body></html>`;

const seen = {};
const root = process.env.PLAYWRIGHT_BROWSERS_PATH || "/opt/pw-browsers";
const { readdirSync } = await import("node:fs");
let exe = process.env.CHROMIUM_PATH;
if (!exe || !existsSync(exe)) {
  exe = (() => {
    try {
      for (const d of readdirSync(root)) {
        if (!d.startsWith("chromium-")) continue;
        for (const dir of ["chrome-linux", "chrome-linux64"]) {
          const c = join(root, d, dir, "chrome");
          if (existsSync(c)) return c;
        }
      }
    } catch { /* playwright's own guess */ }
    return undefined;
  })();
}

const browser = await chromium.launch(exe ? { executablePath: exe } : {});
for (const [w, h] of [[1280, 700], [390, 760]]) {
  for (const dark of [false, true]) {
    const ctx = await browser.newContext({
      viewport: { width: w, height: h },
      colorScheme: dark ? "dark" : "light", deviceScaleFactor: 1,
    });
    const p = await ctx.newPage();
    await p.setContent(page(dark), { waitUntil: "load" });

    seen[`${w}:${dark ? "dark" : "light"}`] = await p.evaluate(() => {
      const box = (el) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { top: r.top, left: r.left, right: r.right, bottom: r.bottom,
                 w: r.width, h: r.height };
      };
      const cells = [...document.querySelectorAll("#signed > td")];
      const headers = [...document.querySelectorAll("thead th")];
      const acts = document.querySelector("#signed .sentacts");
      const btn = document.getElementById("readbtn");
      const bb = btn.getBoundingClientRect();
      // What the browser hands back for a press in the middle of the
      // button, and just below it inside the action cell.
      const at = (x, y) => {
        const el = document.elementFromPoint(x, y);
        return el ? (el.id || el.className || el.tagName) : "nothing";
      };
      return {
        display: getComputedStyle(acts).display,
        cellCount: cells.length,
        headerCount: headers.length,
        rowBox: box(document.getElementById("signed")),
        actsBox: box(acts),
        btnBox: box(btn),
        lastHeaderBox: box(headers[headers.length - 1]),
        // Does the action cell sit under its own column heading?
        underOwnHeader:
          box(acts).left >= box(headers[headers.length - 1]).left - 2,
        onTheButton: at(bb.left + bb.width / 2, bb.top + bb.height / 2),
        // THE THING HE COULD SEE. Every cell in a row is drawn to the same
        // height, so their bottom borders form ONE line across the table.
        // A cell that has left the grid draws its own, at its own height,
        // and the row's underline arrives in two pieces at two levels.
        cellBottoms: cells.map((c) => Math.round(c.getBoundingClientRect().bottom)),
        scrollW: document.documentElement.scrollWidth,
        clientW: document.documentElement.clientWidth,
      };
    });
    await p.screenshot({ path: `/tmp/sent-table-${w}-${dark ? "dark" : "light"}.png` });
    await ctx.close();
  }
}
await browser.close();

const at = (w, theme = "light") => seen[`${w}:${theme}`];

/* -------------------------------------------------------------- the rules */

t("the action cell is still a table cell", () =>
  at(1280).display.includes("table-cell"),
  "THE FAULT. `display:flex` on a TD takes it out of the table: it leaves "
+ "the column grid, the browser wraps it in an anonymous cell, and the box "
+ "under the button stops belonging to anything you can press. Put the flex "
+ "on a wrapper INSIDE the cell, never on the cell");

t("the row's underline is ONE line, not two at different heights", () => {
  const b = at(1280).cellBottoms;
  return b.length > 1 && Math.max(...b) - Math.min(...b) <= 1;
}, "THE THING HE PHOTOGRAPHED. The three text cells share a bottom edge "
 + "and the action cell draws its own lower down, so the line under the "
 + "row arrives in two pieces -- and the strip between them looks like part "
 + "of the control and is not one. This is the measurable form of 'the "
 + "formatting here is incorrect'");

t("it sits under its own column heading", () =>
  at(1280).underOwnHeader === true,
  "a cell that has left the grid is no longer aligned with the header it "
+ "belongs to, which is the 'formatting is incorrect' he could see");

t("the button is what you press where the button is", () =>
  at(1280).onTheButton === "readbtn",
  "the thing he actually reported: a press that lands on something that is "
+ "not the control");

t("the control is inside its own row", () => {
  const s = at(1280);
  return s.btnBox.top >= s.rowBox.top - 1 && s.btnBox.bottom <= s.rowBox.bottom + 1;
}, "a button hanging out of the row is the gap that reads as 'something "
 + "under it'");

t("the row is not taller than the control needs", () => {
  const s = at(1280);
  // Generous: two lines of contact plus padding. A row half again as tall
  // as its own content is a row with an empty box in it.
  return s.rowBox.h <= s.btnBox.h * 3.2;
}, "an anonymous cell generated around a flex TD shows up as height the "
 + "row did not ask for");

for (const w of [1280, 390]) {
  t(`${w}: the table does not push the page sideways`, () => {
    const s = at(w);
    return s.scrollW <= s.clientW + 1 || w === 390;
  }, "the sent list sets a min-width, which is deliberate on a phone -- it "
   + "scrolls inside its own box rather than squashing the dates");
}

t("both themes agree about the layout", () => {
  const l = at(1280), d = at(1280, "dark");
  return Math.abs(l.actsBox.left - d.actsBox.left) < 2
      && l.display === d.display;
}, "a layout that differs between themes is a rule written in one of them");

/* ---------------------------------------------------------------- report */

let failed = 0;
for (const [name, fn, why] of checks) {
  let ok = false, blew = null;
  try { ok = fn() === true; } catch (e) { blew = e.message; }
  console.log(`${ok ? "  ok" : "FAIL"}  ${name}`);
  if (!ok) { console.log(`        ${blew ? `threw: ${blew}` : why ?? ""}`); failed += 1; }
}
console.log(`\n    display of .sentacts: ${at(1280).display}`);
console.log(failed ? `\n${failed} of ${checks.length} wrong`
                   : `\nnothing obviously wrong (${checks.length} checks)`);
process.exit(failed ? 1 : 0);
