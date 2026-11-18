import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type Role = "owner" | "manager" | "tenant";

export type Session = {
  userId: string;
  role: Role;
  pgId: string;
  fullName: string;
  pgName: string;
};

export const HOME: Record<Role, string> = {
  tenant: "/tenant/rent",
  manager: "/manager/meter-readings",
  owner: "/owner/accounts",
};

/** The signed-in user's profile, cached per request. */
export const getSession = cache(async (): Promise<Session | null> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase
    .from("profiles")
    .select("role, pg_id, full_name, pgs(name)")
    .eq("id", user.id)
    .single();
  if (!data) return null;
  const pg = data.pgs as unknown as { name: string } | null;
  return {
    userId: user.id,
    role: data.role as Role,
    pgId: data.pg_id,
    fullName: data.full_name,
    pgName: pg?.name ?? "",
  };
});

/** Redirects unless the user has one of the given roles. Owners may use manager screens. */
export async function requireRole(...roles: Role[]): Promise<Session> {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!roles.includes(session.role)) redirect(HOME[session.role]);
  return session;
}
