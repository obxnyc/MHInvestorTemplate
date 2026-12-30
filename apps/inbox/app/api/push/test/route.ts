import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/supabase-server";
import { pushToStaff } from "@/lib/push";

export const runtime = "nodejs";

/** A test alert, to the devices of whoever pressed the button and nobody
 *  else's. Says how many took it: "sent" to no devices is not sent. */
export async function POST() {
  const staff = await requireStaff();
  if (!staff) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  const devices = await pushToStaff([staff.id], {
    title: "Test alert",
    body: "Alerts are working on this device.",
    url: "/alerts",
    tag: "test-alert",
  });
  return NextResponse.json({ devices });
}
