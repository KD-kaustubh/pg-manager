import { requireRole } from "@/lib/auth";

export default async function TenantLayout({ children }: { children: React.ReactNode }) {
  await requireRole("tenant");
  return children;
}
