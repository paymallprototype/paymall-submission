import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { Caller } from "../_shared/auth.ts";
import type { Route } from "../_shared/http.ts";

/** What every master admin handler gets. */
export type PA = { c: Caller; admin: SupabaseClient; adminId: string };
/** A handler returns undefined when the request is not one of its routes. */
export type Handler = (pa: PA, req: Request, route: Route) => Promise<unknown | undefined>;

export const likeEscape = (s: string) => s.replace(/[\\%_]/g, (m) => "\\" + m);
