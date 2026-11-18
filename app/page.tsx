import { redirect } from "next/navigation";
import { getSession, HOME } from "@/lib/auth";

export default async function Home() {
  const session = await getSession();
  redirect(session ? HOME[session.role] : "/login");
}
