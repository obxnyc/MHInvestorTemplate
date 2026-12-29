import type { SupabaseClient } from "@supabase/supabase-js";
import { BUCKET } from "./media";

/** What a phone camera produces, and nothing else. This bucket is read back
 *  into an <img> on someone's phone; anything outside these types has no
 *  business being rendered there. */
const EXTENSION: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
  "image/heic": "heic", "image/heif": "heif",
};
const MAX_BYTES = 12 * 1024 * 1024;
const MAX_PHOTOS = 8;

/** Keep the photos sent from a vendor's link. All of them are checked before
 *  any is stored. */
export async function keepPhotos(
  db: SupabaseClient, jobId: string, photos: File[],
): Promise<{ paths: string[] } | { error: string; status: number }> {
  if (photos.length > MAX_PHOTOS) return { error: `Up to ${MAX_PHOTOS} photos at a time.`, status: 400 };
  const typeOf = (f: File) => (f.type || "").split(";")[0]!.trim().toLowerCase();
  for (const f of photos) {
    if (!EXTENSION[typeOf(f)]) return { error: "That file isn't a photo.", status: 400 };
    if (f.size > MAX_BYTES) return { error: "That photo is too large.", status: 400 };
  }
  const paths: string[] = [];
  for (const [i, photo] of photos.entries()) {
    const type = typeOf(photo);
    // The job id is in the path, which is what lets office staff read it under
    // the rule that already governs work orders rather than a second one.
    const path = `work-orders/${jobId}/${Date.now()}-${i}.${EXTENSION[type]}`;
    const { error } = await db.storage.from(BUCKET)
      .upload(path, new Uint8Array(await photo.arrayBuffer()), { contentType: type });
    if (error) {
      console.error("work order photo upload failed", error);
      return { error: "The photo didn't upload. Try again.", status: 502 };
    }
    paths.push(path);
  }
  return { paths };
}
