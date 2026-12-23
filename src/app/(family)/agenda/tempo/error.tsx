"use client";

import Link from "next/link";
import { CalendarX2 } from "lucide-react";
import { useT } from "@/lib/i18n/client";
import "@/components/agenda/tempo/tempo.css";

// Production builds strip server error messages, so the copy here is fixed.
export default function FamilyTempoError({ reset }: { reset: () => void }) {
  const t = useT();
  return (
    <div className="agenda-full-bleed">
      <div className="tempo">
        <div role="alert" className="error-card">
          <CalendarX2 size={36} />
          <h1>{t("You can't open Family Tempo")}</h1>
          <p>
            {t("Family Tempo is only visible to family members who are allowed to view the family agenda. Ask a Family Chief to grant you agenda access, or check that the agenda tool is turned on.")}
          </p>
          <div className="acts">
            <button type="button" className="btn primary" onClick={reset}>{t("Try again")}</button>
            <Link className="btn" href="/agenda">{t("Back to agenda")}</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
