"use client";
import { useState } from "react";

/** The things done to a conversation now and then, behind one word, so the
 *  header holds only what is done every time. */
export default function ThreadMore({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="threadmore">
      <button type="button" className="btn" aria-expanded={open}
              onClick={() => setOpen((v) => !v)}>More</button>
      {open && (
        <>
          <button type="button" className="scrim" aria-hidden="true" tabIndex={-1}
                  onClick={() => setOpen(false)} />
          {/* A press that opens something else has finished with the menu.
              The privacy panel lives inside it and stays. */}
          <div className="ovmenu" onClick={(e) => {
            if ((e.target as HTMLElement).closest(".ovitem")) setOpen(false);
          }}>{children}</div>
        </>
      )}
    </span>
  );
}
