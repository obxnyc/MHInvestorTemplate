"use client";
import { useState } from "react";
import Compose from "./Compose";
import NewGroup from "./NewGroup";
import ThreadMore from "./ThreadMore";

/** The actions that belong to this screen, on this screen. One button for the
 *  thing done every day; the group and the staff notice are under More. */
export default function InboxHeader({ canBroadcast }: { canBroadcast: boolean }) {
  const [compose, setCompose] = useState<"new" | "broadcast" | null>(null);
  const [group, setGroup] = useState(false);
  return (
    <>
      <div className="pagebar">
        <h1>Messages</h1>
        <span className="sp" />
        <button className="btn pri" onClick={() => setCompose("new")}>New message</button>
        <ThreadMore>
          <button className="ovitem" onClick={() => setGroup(true)}>New group</button>
          {canBroadcast && (
            <button className="ovitem" onClick={() => setCompose("broadcast")}>
              Message all staff
            </button>
          )}
        </ThreadMore>
      </div>
      {group && <NewGroup onClose={() => setGroup(false)} />}
      {compose && <Compose mode={compose} onClose={() => setCompose(null)} />}
    </>
  );
}
