"use client";
import { useEffect } from "react";

/** Tells the office the link was opened. Shows nothing. */
export default function JobSeen({ token }: { token: string }) {
  useEffect(() => {
    void fetch(`/api/jobs/link/${token}/seen`, { method: "POST" }).catch(() => {});
  }, [token]);
  return null;
}
