"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { dollars } from "@/lib/collections";

/** One line above a conversation: what they owe and the next step. Nothing at
 *  all when they owe nothing. */
export default function RentLine({ contactId }: { contactId: string }) {
  const [card, setCard] = useState<{ id: number; balanceCents: number; say: string; yours: boolean } | null>(null);
  useEffect(() => {
    let on = true;
    setCard(null);
    fetch(`/api/collections/card?contact=${contactId}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null)).then((o) => { if (on) setCard(o?.card ?? null); }).catch(() => {});
    return () => { on = false; };
  }, [contactId]);
  if (!card) return null;
  return (
    <div className="openjobs">
      <Link href={`/collections?tenant=${card.id}`} className={card.yours ? "yours" : ""}>
        <span className="js">Rent balance {dollars(card.balanceCents)}</span>
        <span className="jd">{card.say}</span>
      </Link>
    </div>
  );
}
