import { Construction } from "lucide-react";
import { EmptyState } from "@/components/core/empty-state";
import { PageHeader } from "@/components/core/page-header";
import { getT } from "@/lib/i18n/server";

type FeaturePlaceholderProps = {
  title: string;
  description?: string;
  note?: string;
};

/**
 * Consistent scaffold placeholder for modules that are wired into routing and
 * navigation but not yet implemented. Replace with real feature pages.
 */
export async function FeaturePlaceholder({
  title,
  description,
  note,
}: FeaturePlaceholderProps) {
  const t = await getT();
  return (
    <>
      <PageHeader title={title} description={description} />
      <div className="mt-6">
        <EmptyState
          icon={Construction}
          title={t("{title} is coming soon", { title: t(title) })}
          description={
            note ??
            t(
              "The {title} module is scaffolded. Implementation will land here as the Famora feature set is built out.",
              { title: t(title) },
            )
          }
        />
      </div>
    </>
  );
}