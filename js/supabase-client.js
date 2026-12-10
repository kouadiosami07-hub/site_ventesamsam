import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

const configured = /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(SUPABASE_URL)
  && SUPABASE_ANON_KEY.length > 30
  && !SUPABASE_URL.includes("VOTRE-PROJET")
  && !SUPABASE_ANON_KEY.includes("VOTRE-CLE");

export let supabase = null;
if (configured) {
  const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2");
  supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });
}

export const isSupabaseConfigured = configured;
