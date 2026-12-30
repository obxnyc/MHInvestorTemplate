import { randomBytes } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * The sign-in account behind a new member of staff.
 *
 * Usually made here. But an address can already have a sign-in with NO staff
 * row behind it: "Email me a link" used to create one for any address typed
 * into it, and 30 December 2026 that is how an employee ended up unable to
 * get in and unable to be added -- the email worked, opened nothing, and
 * every way of adding him said "somebody already uses that email".
 *
 * So a sign-in that belongs to nobody is taken up. One that belongs to a
 * member of staff, active or not, is refused exactly as before.
 *
 * Its password is replaced with one nobody knows. Whoever made the sign-in
 * chose that password, and it was not necessarily the person being added.
 */
export type NewLogin = { ok: true; id: string; made: boolean } | { ok: false; taken: boolean; error: string };

const PAGE = 200;

export async function newLogin(auth: SupabaseClient, email: string): Promise<NewLogin> {
  const { data, error } = await auth.auth.admin.createUser({ email, email_confirm: true });
  if (data?.user) return { ok: true, id: data.user.id, made: true };
  const said = error?.message ?? "Could not create the account.";
  if (!/already/i.test(said)) return { ok: false, taken: false, error: said };

  const taken: NewLogin = { ok: false, taken: true, error: said };
  let id: string | null = null;
  for (let page = 1; page <= 50 && !id; page++) {
    const { data: list, error: listError } =
      await auth.auth.admin.listUsers({ page, perPage: PAGE });
    if (listError) return taken;
    id = list.users.find((u) => u.email?.toLowerCase() === email.toLowerCase())?.id ?? null;
    if (list.users.length < PAGE) break;
  }
  if (!id) return taken;

  // A failed read is not "nobody": without a clear no, it stays taken.
  const { data: staff, error: staffError } = await auth
    .from("staff").select("id").eq("id", id).maybeSingle();
  if (staffError || staff) return taken;

  const { error: resetError } = await auth.auth.admin.updateUserById(id, {
    password: randomBytes(32).toString("base64url"), email_confirm: true,
  });
  if (resetError) return { ok: false, taken: false, error: resetError.message };
  return { ok: true, id, made: false };
}

/** Undo, when the staff row could not be written. Only what was made here. */
export async function undoLogin(auth: SupabaseClient, login: { id: string; made: boolean }) {
  if (login.made) await auth.auth.admin.deleteUser(login.id);
}
