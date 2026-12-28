"use client";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import AccountMenu from "./AccountMenu";
import { isClockOnly, type Role } from "@/lib/roles";
import OmniSearch from "@/components/OmniSearch";
import { navFor, onPage, type Item } from "@/lib/nav";

/**
 * The bar across the top of everything.
 *
 * Brand on the left, where every application on the internet puts the way home.
 * Destinations on the right. Nothing else: the actions that belong to a screen
 * live on that screen, because a header that carries "New Message" is a header
 * that has to explain itself on the page about vendor invoices.
 *
 * Built to take more destinations than it has. This is the shared line today;
 * the same bar is where Boats, Slips or Properties go when there are any.
 */
export default function AppHeader(
  { name, role, hidden = [], readsAll = false }: {
    name: string; role: Role;
    /** Areas this person is not shown (staff.hidden_areas). */
    hidden?: string[];
    /** The one person who reads everything -- the owner -- gets the record. */
    readsAll?: boolean;
  },
) {
  const path = usePathname();
  const nav_ = useRef<HTMLElement>(null);
  // Which pages, in which menu, for which person: lib/nav.ts.
  const nav = navFor(role, hidden);

  // If the nav is scrolled sideways, the page you are on can be off the end
  // of it -- and a nav that does not show where you are is worse than one you
  // have to swipe.
  useEffect(() => {
    const here = nav_.current?.querySelector<HTMLElement>("a.on");
    here?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [path]);

  const on = (href: string) => onPage(path, href);
  const onItem = (i: Item) => (i.under?.length ? i.under.some((u) => on(u.href)) : on(i.href));

  return (
    <header className="apphead">
      {/* The logo goes to YOUR screen, not the shared inbox. Those are
          different questions -- "what am I supposed to be doing" and "what has
          come in" -- and the way home should answer the first. */}
      <Link href={isClockOnly(role) ? "/clock" : "/home"} className="brandmark"
            aria-label="Larabee Homes — your dashboard">
        {/* The actual mark, not two letters in a box. The company has a logo;
            a lettered square in its place reads as a placeholder nobody got
            round to replacing, which is what it was. */}
        <Image src="/icon-192.png" alt="" width={32} height={32}
               className="brandlogo" priority />
        <span className="brandname">Larabee Homes</span>
      </Link>

      {/* The destinations scroll sideways when they do not fit; the account
          menu does not, because it is outside this element. On a narrow
          window the four links used to push the avatar off the right-hand
          edge, where the shell's overflow:hidden clipped it -- and the way to
          sign out was behind it. A nav that overflows should be swipeable;
          the way out of the app should never move. */}
      {/* Crew get one screen and no search: there is nothing for them to
          find, and a box that returns other people's lots to somebody here
          to clock in is a box that should not be on their phone. */}
      {!isClockOnly(role) ? <OmniSearch /> : null}

      <nav className="topnav" aria-label="Main" ref={nav_}>
        {nav.map((i) => i.under && i.under.length > 1
          ? <NavGroup key={i.label} item={i} here={onItem(i)} on={on} />
          : (
            <Link key={i.href} href={i.href} className={onItem(i) ? "on" : ""}
                  aria-current={onItem(i) ? "page" : undefined}>
              {i.label}
            </Link>
          ))}
      </nav>
      <AccountMenu name={name} role={role} readsAll={readsAll} />
    </header>
  );
}

/* A heading with its pages under it. Hover opens it with a mouse, and a click
   goes to the first page. A finger has no hover, so there a tap on the
   heading opens the list: going straight to the first page would leave the
   others behind a ten-pixel arrow, which is nowhere.

   The list is position:fixed and placed from the heading's own box, because
   the nav scrolls sideways on a phone (overflow-x:auto) and anything
   absolutely positioned inside a scrolling box is clipped by it -- the menu
   would open and be cut off at the bottom of the header. It is kept inside
   the window on both sides; the account menu once opened off the left edge. */
function NavGroup({ item, here, on }: { item: Item; here: boolean; on: (href: string) => boolean }) {
  const [open, setOpen] = useState<{ left: number; top: number } | null>(null);
  const box = useRef<HTMLSpanElement>(null);
  const shut = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finger = useRef(false);
  const path = usePathname();
  useEffect(() => { setOpen(null); }, [path]);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(null); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(null); };
    const gone = () => setOpen(null);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    window.addEventListener("resize", gone);
    box.current?.closest(".topnav")?.addEventListener("scroll", gone);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
      window.removeEventListener("resize", gone);
      box.current?.closest(".topnav")?.removeEventListener("scroll", gone);
    };
  }, [open]);
  const show = () => {
    if (shut.current) clearTimeout(shut.current);
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    const width = 200;
    setOpen({ left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)), top: r.bottom + 4 });
  };
  const hide = () => { shut.current = setTimeout(() => setOpen(null), 150); };
  const mouse = (e: React.PointerEvent) => e.pointerType === "mouse";
  return (
    <span className={`navgroup${here ? " on" : ""}${open ? " open" : ""}`} ref={box}
          onPointerDown={(e) => { finger.current = !mouse(e); }}
          onPointerEnter={(e) => mouse(e) && show()} onPointerLeave={(e) => mouse(e) && hide()}>
      <Link href={item.href} className={here ? "on" : ""} aria-current={here ? "page" : undefined}
            onClick={(e) => {
              // A keyboard's Enter is a click with no pointer (detail 0): it goes.
              if (!finger.current || e.detail === 0) return;
              e.preventDefault();
              if (open) setOpen(null); else show();
            }}>{item.label}</Link>
      <button type="button" className="navcaret" aria-label={`More under ${item.label}`} aria-expanded={!!open}
              onClick={() => (open ? setOpen(null) : show())}>
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M2 3.75 5 6.75 8 3.75" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open ? (
        <span className="navmenu" role="menu" style={{ left: open.left, top: open.top }}>
          {item.under!.map((u) => (
            <Link key={u.href + u.label} href={u.href} role="menuitem" className={on(u.href) ? "on" : ""}>{u.label}</Link>
          ))}
        </span>
      ) : null}
    </span>
  );
}
