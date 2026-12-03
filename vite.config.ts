import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_SUPABASE_");
  if (
    env.VITE_SUPABASE_PUBLISHABLE_KEY &&
    !env.VITE_SUPABASE_PUBLISHABLE_KEY.startsWith("sb_publishable_")
  )
    throw Error("请仅使用 sb_publishable_ 开头的公开客户端密钥");
  if (
    Boolean(env.VITE_SUPABASE_URL) !==
    Boolean(env.VITE_SUPABASE_PUBLISHABLE_KEY)
  )
    throw Error("Supabase URL 和公开密钥必须成对配置");
  return { plugins: [react()], base: "./" };
});
