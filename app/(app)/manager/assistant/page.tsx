import { requireRole } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { AssistantChat } from "./chat";

export default async function AssistantPage() {
  await requireRole("manager", "owner");
  return (
    <>
      <PageHeader title="Ask your PG" description="Plain-English questions about your PG, answered from its own data. It reads; it never changes anything." />
      <AssistantChat />
    </>
  );
}
