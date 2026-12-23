import { OfflineLinks } from "@/components/shared/parts";

export default function SharedLayout({ children }: { children: React.ReactNode }) {
  return <OfflineLinks>{children}</OfflineLinks>;
}
