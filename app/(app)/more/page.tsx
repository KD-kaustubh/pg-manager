import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { MoreList } from "@/components/role-nav";
import { Card, PageHeader } from "@/components/ui";

export default async function MorePage() {
  const session = await getSession();
  if (!session) redirect("/login");
  return (
    <>
      <PageHeader title="More" />
      <Card className="overflow-hidden">
        <MoreList role={session.role} />
      </Card>
    </>
  );
}
