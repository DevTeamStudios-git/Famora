import { Lexend } from "next/font/google";
import { requireAccess } from "@/server/workspace-access";
import { ClockKeeper } from "@/components/tools/clock/keeper";
import { ToolsProvider } from "@/components/tools/provider";
import { ToolSkeleton } from "@/components/tools/surface";

// Only fetched by members who choose the easier-to-read font.
const lexend = Lexend({ variable: "--font-lexend", subsets: ["latin"], preload: false });

export default async function PersonalToolsLayout({ children }: { children: React.ReactNode }) {
  const access = await requireAccess();
  return (
    <div className={`${lexend.variable} contents`}>
      <ToolsProvider userId={access.user.id} fallback={<ToolSkeleton />}><ClockKeeper>{children}</ClockKeeper></ToolsProvider>
    </div>
  );
}
