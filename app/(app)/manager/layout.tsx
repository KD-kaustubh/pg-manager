import { requireRole } from "@/lib/auth";

// Owners of small PGs often run things themselves, so they can use the manager screens too.
export default async function ManagerLayout({ children }: { children: React.ReactNode }) {
  await requireRole("manager", "owner");
  return children;
}
