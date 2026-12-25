import type { Metadata } from "next";
import { ToolSettings } from "@/components/tools/settings-panel";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("Tool settings") };
}
export default function Page() {
  return <ToolSettings />;
}
