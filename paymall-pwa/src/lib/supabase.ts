import { createClient, SupabaseClient } from '@supabase/supabase-js';

const rawUrl = (import.meta.env?.VITE_SUPABASE_URL ?? '').trim();
const rawAnonKey = (import.meta.env?.VITE_SUPABASE_ANON_KEY ?? '').trim();

const PLACEHOLDER_VALUES = new Set([
  '',
  'MY_SUPABASE_URL',
  'MY_SUPABASE_ANON_KEY',
  'your-project-url',
  'your-anon-key',
]);

export const supabaseUrl = rawUrl.replace(/\/+$/, '');
export const supabaseAnonKey = rawAnonKey;

export const isSupabaseConfigured =
  Boolean(supabaseUrl) &&
  Boolean(supabaseAnonKey) &&
  !PLACEHOLDER_VALUES.has(supabaseUrl) &&
  !PLACEHOLDER_VALUES.has(supabaseAnonKey) &&
  /^https?:\/\//i.test(supabaseUrl);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;
