"use client";

import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

// Production builds strip server error messages, so the copy here is fixed.
export default function FamilyTempoError({ reset }: { reset: () => void }) {
  return (
    <div
      role="alert"
      className="mx-auto mt-10 max-w-lg space-y-4 rounded-2xl border border-indigo-500/30 bg-[#0d1024] p-8 text-slate-100"
    >
      <ShieldAlert className="size-8 text-indigo-300" />
      <h1 className="text-[26px] font-medium leading-tight">
        You can&apos;t open Family Tempo
      </h1>
      <p className="text-sm text-slate-300">
        Family Tempo is only visible to family members who are allowed to view
        the family agenda. Ask a Family Chief to grant you agenda access, or
        check that the agenda tool is turned on.
      </p>
      <div className="flex gap-3">
        <Button onClick={reset}>Try again</Button>
        <Button asChild variant="outline">
          <Link href="/agenda">Back to agenda</Link>
        </Button>
      </div>
    </div>
  );
}
