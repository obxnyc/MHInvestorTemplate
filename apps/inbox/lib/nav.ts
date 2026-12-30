/**
 * What is on the bar across the top, and who is offered it.
 *
 * Grouped by area (Cade, 28 December 2026): seven places at most, whatever
 * is built next. A NEW SCREEN GOES UNDER THE AREA IT BELONGS TO, not beside
 * the others -- the bar had grown to eleven and was about to be thirteen.
 * Home, Messages and Maintenance stay one press away; they are the day.
 *
 * Here rather than in the header so it can be run by nav.test.mjs: "what is
 * this person offered" is a question about people, and a component is a
 * poor place to ask it.
 */
import { hiddenHref } from "./areas";
import { canSeeOffice, canSeeRepairs, isClockOnly, isDesk } from "./roles";

/** Who a page lets in. It must say what the PAGE says -- nav.test.mjs reads
 *  the pages and compares -- because a link that sends somebody back to the
 *  inbox reads as a broken button. */
export type Who = "all" | "repairs" | "office" | "desk" | "admin";
export type Page = { href: string; label: string; who: Who };
export type Item = { href: string; label: string; under?: Page[] };

const BAR: (Page | { label: string; under: Page[] })[] = [
  { href: "/home", label: "Home", who: "all" },
  { href: "/", label: "Messages", who: "all" },
  { href: "/jobs", label: "Maintenance", who: "repairs" },
  { label: "Tenants", under: [
    { href: "/leasing", label: "Leasing", who: "office" },
  ] },
  { label: "Properties", under: [
    { href: "/properties", label: "Properties", who: "all" },
    { href: "/projects", label: "Projects", who: "all" },
    { href: "/buying", label: "Buying", who: "office" },
  ] },
  { label: "Investors", under: [
    { href: "/owners", label: "Investors", who: "office" },
    { href: "/distributions", label: "Owner distributions", who: "desk" },
  ] },
  { label: "Crew", under: [
    { href: "/clock", label: "On the clock", who: "all" },
    { href: "/timesheets", label: "Timesheets", who: "office" },
    { href: "/pay", label: "Friday pay", who: "desk" },
    { href: "/crew", label: "Crews & texts", who: "desk" },
  ] },
];

/* Crew have one job here, and the shared inbox carries tenants' messages. */
const CLOCK_BAR: Page[] = [
  { href: "/clock", label: "On the clock", who: "all" },
  { href: "/projects", label: "Projects", who: "all" },
];

const admits = (who: Who, role: string): boolean =>
  who === "all" ? true
  : who === "repairs" ? canSeeRepairs(role)
  : who === "office" ? canSeeOffice(role)
  : who === "desk" ? isDesk(role)
  : role === "admin";

/** The bar for one person. A page they cannot open is not on it; a menu with
 *  nothing left is gone; and a menu with one page left is that page, under
 *  its own name -- a list of one is a press that achieves nothing, and
 *  "Tenants" opening the leasing board would be a label that is wrong. */
export function navFor(role: string, hidden: readonly string[] = []): Item[] {
  const may = (p: Page) => admits(p.who, role) && !hiddenHref(p.href, hidden);
  const plain = ({ href, label }: Page): Item => ({ href, label });
  if (isClockOnly(role)) return CLOCK_BAR.filter(may).map(plain);
  return BAR.flatMap((i): Item[] => {
    if (!("under" in i)) return may(i) ? [plain(i)] : [];
    const under = i.under.filter(may);
    if (under.length < 2) return under.map(plain);
    return [{ href: under[0].href, label: i.label, under }];
  });
}

/** Behind the initials at the top right. The record -- every message as it
 *  was written -- is only for whoever reads everything; the page and its API
 *  refuse anybody else whatever this says. */
export function accountLinks(readsAll: boolean): { href: string; label: string }[] {
  return [
    { href: "/account", label: "Your sign-in" },
    { href: "/alerts", label: "Phone alerts" },
    { href: "/settings", label: "Settings" },
    ...(readsAll ? [{ href: "/record", label: "Record" }] : []),
  ];
}

/** Whether the page being looked at is this one, or inside it. */
export const onPage = (path: string, href: string): boolean =>
  href === "/" ? path === "/" || path.startsWith("/c/") || path.startsWith("/team")
               : path === href || path.startsWith(`${href}/`);
