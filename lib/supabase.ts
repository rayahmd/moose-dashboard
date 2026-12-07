import { createClient, SupabaseClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_KEY;

export const DEVICE_ID = process.env.NEXT_PUBLIC_DEVICE_ID || "enose-1";
export const isConfigured = Boolean(url && key);

let client: SupabaseClient | null = null;

export function supabase(): SupabaseClient {
  if (!client) {
    if (!url || !key) throw new Error("Supabase belum dikonfigurasi");
    client = createClient(url, key, { realtime: { params: { eventsPerSecond: 10 } } });
  }
  return client;
}
