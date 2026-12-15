import { notFound } from "next/navigation";
import { loadConfig } from "@/lib/config";
import ChatSimulator from "./ChatSimulator";

export const dynamic = "force-dynamic";
export const metadata = { title: "WhatsApp simulator · local" };

export default function Page() {
  if (!loadConfig().localMode) notFound();
  return <ChatSimulator />;
}
