import { LanguageSwitcher } from "@/components/i18n/language-switcher";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center bg-background px-4 py-10">
      <div className="absolute right-4 top-4">
        <LanguageSwitcher compact />
      </div>
      <div className="w-full max-w-sm">{children}</div>
    </div>
  );
}
