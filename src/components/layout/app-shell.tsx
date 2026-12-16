import { AppSidebar } from "@/components/layout/app-sidebar";
import { Topbar } from "@/components/layout/topbar";
import { MobileNav } from "@/components/layout/mobile-nav";
import type { ShellUser } from "@/components/layout/user-menu";
import { NavigationProgress } from "@/components/layout/navigation-progress";

type AppShellProps = {
  user: ShellUser;
  familyName: string;
  isAdmin: boolean;
  enabledFeatures: string[];
  children: React.ReactNode;
};

export function AppShell({
  user,
  familyName,
  isAdmin,
  enabledFeatures,
  children,
}: AppShellProps) {
  return (
    <div className="flex min-h-dvh w-full bg-background">
      <NavigationProgress />
      <AppSidebar
        user={user}
        familyName={familyName}
        isAdmin={isAdmin}
        enabledFeatures={enabledFeatures}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          user={user}
          familyName={familyName}
          isAdmin={isAdmin}
          enabledFeatures={enabledFeatures}
        />
        <main className="workspace-canvas mx-auto flex-1 px-4 pb-24 pt-4 sm:px-6 sm:pt-6 lg:px-8 lg:pb-10">
          {children}
        </main>
      </div>
      <MobileNav enabledFeatures={enabledFeatures} isAdmin={isAdmin} />
    </div>
  );
}
