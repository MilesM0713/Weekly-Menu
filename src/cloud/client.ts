import { createClient, type User } from "@supabase/supabase-js";
import { db, selectAccount } from "../db";
let signingOut = false;
export async function logout() {
  if (!cloud) return;
  signingOut = true;
  try {
    const { error } = await cloud.auth.signOut({ scope: "local" });
    if (error) throw Error("退出失败，请检查网络");
    document.getElementById("root")?.replaceChildren();
    await db.delete();
    location.reload();
  } finally {
    signingOut = false;
  }
}
const url = import.meta.env.VITE_SUPABASE_URL,
  key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
export const cloud =
  url && key?.startsWith("sb_publishable_")
    ? createClient(url, key, {
        auth: {
          storageKey: "weekly-menu-auth-v11",
          persistSession: true,
          detectSessionInUrl: false,
        },
      })
    : null;
export let account: User | null = null;
export async function initializeAccount() {
  if (!cloud) return;
  if (navigator.onLine) {
    const { data, error } = await cloud.auth.getSession();
    if (error) throw Error("无法读取账号会话，请重新打开网站");
    account = data.session?.user ?? null;
  } else {
    const cached = JSON.parse(
      localStorage.getItem("weekly-menu-auth-v11") ?? "null",
    );
    account = cached?.user ?? null;
  }
  if (account) selectAccount(account.id);
  cloud.auth.onAuthStateChange((event, session) => {
    if (event === "INITIAL_SESSION" && !navigator.onLine) return;
    if (!signingOut && (session?.user.id ?? null) !== (account?.id ?? null)) {
      document.getElementById("root")?.replaceChildren();
      location.reload();
    }
  });
}
