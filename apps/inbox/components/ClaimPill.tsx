"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { threadChanged } from "@/lib/refresh";

/**
 * Say that this conversation is yours to answer, or stop saying so.
 *
 * It was an orange "Take it" in every header, which read as something that
 * had to be pressed before doing anything else. Nothing needs it: anybody can
 * answer anything. It is one line in More, for the days two people are on.
 *
 * Two people pressing at once resolve to one winner on the server, and the
 * other is told who.
 */
export default function ClaimPill(
  { conversationId, holderName, isMine }:
  { conversationId: string; holderName: string | null; isMine: boolean },
) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [conflict, setConflict] = useState<string | null>(null);

  async function send(method: "POST" | "DELETE") {
    setConflict(null);
    const res = await fetch(`/api/conversations/${conversationId}/claim`, { method });
    if (res.status === 409) setConflict((await res.json()).heldBy);
    start(() => (threadChanged(), router.refresh()));
  }

  const holder = conflict ?? holderName;
  return isMine ? (
    <button className="ovitem" onClick={() => void send("DELETE")} disabled={pending}>
      Stop handling this
    </button>
  ) : (
    <button className="ovitem" onClick={() => void send("POST")} disabled={pending}>
      {holder ? `Take over from ${holder}` : "I'm handling this"}
    </button>
  );
}
