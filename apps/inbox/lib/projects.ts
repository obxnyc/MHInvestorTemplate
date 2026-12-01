import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BUCKET } from "./media";

/**
 * Projects: shared shapes and the few rules the routes have in common.
 *
 * The routes check who is asking; the database checks again (075). A rule
 * kept only in a route is the rule the next route forgets.
 */

export type Stage = "pre" | "approved" | "in_progress" | "closeout" | "closed";
export const STAGES: Stage[] = ["pre", "approved", "in_progress", "closeout", "closed"];

export const STAGE_LABEL: Record<Stage, { en: string; es: string }> = {
  pre: { en: "Pre-work", es: "Antes del trabajo" },
  approved: { en: "Approved", es: "Aprobado" },
  in_progress: { en: "In progress", es: "En curso" },
  closeout: { en: "Close-out", es: "Cierre" },
  closed: { en: "Closed", es: "Cerrado" },
};

export const isStage = (v: unknown): v is Stage =>
  typeof v === "string" && (STAGES as string[]).includes(v);

/** Where a project's files live. Everything under one prefix per project, so a
 *  path handed back by a phone can be checked against the project it claims. */
export const projectPrefix = (projectId: string) => `projects/${projectId}/`;

export const belongsToProject = (path: string, projectId: string): boolean =>
  typeof path === "string"
  && path.startsWith(projectPrefix(projectId))
  && !path.includes("..")
  && /^[\w./-]+$/.test(path);

/** What a phone may upload, and how big. Video is the reason uploads go
 *  straight from the phone to storage: a server function refuses a body of
 *  more than a few megabytes, and a minute of phone video is a hundred. */
export const UPLOAD_TYPES: Record<string, { ext: string; kind: "photo" | "video" | "audio"; max: number }> = {
  "image/jpeg": { ext: "jpg", kind: "photo", max: 25e6 },
  "image/png": { ext: "png", kind: "photo", max: 25e6 },
  "image/webp": { ext: "webp", kind: "photo", max: 25e6 },
  "image/heic": { ext: "heic", kind: "photo", max: 25e6 },
  "image/heif": { ext: "heif", kind: "photo", max: 25e6 },
  "video/mp4": { ext: "mp4", kind: "video", max: 500e6 },
  "video/quicktime": { ext: "mov", kind: "video", max: 500e6 },
  "video/webm": { ext: "webm", kind: "video", max: 500e6 },
  "audio/webm": { ext: "webm", kind: "audio", max: 25e6 },
  "audio/mp4": { ext: "m4a", kind: "audio", max: 25e6 },
  "audio/mpeg": { ext: "mp3", kind: "audio", max: 25e6 },
  "audio/ogg": { ext: "ogg", kind: "audio", max: 25e6 },
  "audio/wav": { ext: "wav", kind: "audio", max: 25e6 },
};

export const baseType = (t: unknown) => String(t ?? "").split(";")[0].trim().toLowerCase();

/** Signed links for a list of stored paths, an hour long. Missing ones come
 *  back absent rather than as a broken image. */
export async function signPaths(db: SupabaseClient, paths: string[]): Promise<Record<string, string>> {
  const list = paths.filter(Boolean);
  if (!list.length) return {};
  const { data } = await db.storage.from(BUCKET).createSignedUrls(list, 3600);
  const out: Record<string, string> = {};
  for (const row of data ?? []) if (row.path && row.signedUrl) out[row.path] = row.signedUrl;
  return out;
}

/* ---------------------------------------------------- reading a voice note */

const Reading = z.object({
  /** ISO 639-1 of what was said. */
  language: z.string(),
  /** The note in English; empty when it already is English. */
  english: z.string(),
  /** One short sentence for the office. */
  summary: z.string(),
  /** Work or materials the note says are needed. Empty when it only reports. */
  lines: z.array(z.object({
    trade: z.string(),
    description: z.string(),
    qty: z.number().nullable(),
    unit: z.string().nullable(),
  })),
});
export type NoteReading = z.infer<typeof Reading>;

const SYSTEM = `You read a voice note recorded by a crew member working on a \
manufactured or site-built home for Larabee Homes, a property company in North \
Carolina. The note has already been transcribed, and may be in English or Spanish.

Return:
- language: the language it was spoken in.
- english: a faithful English translation when it is not English; empty when it is.
- summary: one plain sentence for the office saying what the crew found or needs.
- lines: each piece of work or material the note says is NEEDED, as a scope line \
("Replace subfloor under tub", trade "Carpentry", qty 2, unit "sheets 3/4 in plywood"). \
Use only what was said. Never invent a quantity: use null when none was given. \
A note that only reports progress ("finished the kitchen") has no lines.

Trades to choose from: Carpentry, Plumbing, Electrical, HVAC, Flooring, Painting, \
Roofing, Skirting, Appliances, Cleaning, Lawn, Pest control, Other.`;

/** Never throws: a note that could not be read is still a note somebody can
 *  listen to, and the office is told so rather than shown a guess. */
export async function readNote(text: string, context: string): Promise<NoteReading | null> {
  if (!process.env.ANTHROPIC_API_KEY || !text.trim()) return null;
  try {
    const res = await new Anthropic().messages.parse({
      model: "claude-sonnet-5",
      max_tokens: 1200,
      system: SYSTEM,
      output_config: { format: zodOutputFormat(Reading), effort: "low" },
      messages: [{ role: "user", content: `${context}\n\nThe note:\n${text}` }],
    });
    if (res.stop_reason === "refusal") return null;
    return res.parsed_output ?? null;
  } catch (e) {
    console.error("voice note could not be read", e);
    return null;
  }
}
