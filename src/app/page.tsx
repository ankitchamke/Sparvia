import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function RootPage() {
  const { userId } = await auth();

  if (userId) {
    redirect("/operations");
  }

  redirect("/sign-in");
}
