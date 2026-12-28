"use client";
import { useState } from "react";
import Link from "next/link";
import HandOff from "./HandOff";

/**
 * The way from a conversation to the repair it is about.
 *
 * On the thread itself, as a button in words: it has been hidden twice, once
 * behind the three dots on a message and once behind "Send to…", and found by
 * nobody either time.
 *
 * WITH A TICKET ALREADY OPEN IT OPENS THAT ONE. It used to say "Create
 * ticket" whatever was there, so a request the app had already filed was
 * filed a second time by the first person to press it, and the second copy
 * was the one with the note on it. Raising another is still possible, from
 * More, because one tenant can have two different things wrong.
 */
export default function SendTo(
  { messageId, preview, ticketId }:
  { messageId: string; preview: string; ticketId?: string | null },
) {
  const [sheet, setSheet] = useState(false);

  if (ticketId) {
    return <Link className="btn pri" href={`/jobs?job=${ticketId}`}>Open work order</Link>;
  }
  return (
    <>
      <button type="button" className="btn pri" onClick={() => setSheet(true)}>
        Create work order
      </button>
      {sheet && (
        <HandOff messageId={messageId} preview={preview}
                 defaultMode="job" onClose={() => setSheet(false)} />
      )}
    </>
  );
}
