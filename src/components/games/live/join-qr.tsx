"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { useT } from "@/lib/i18n/client";

/** QR code for the join link, rendered locally as SVG (nothing is sent anywhere). */
export function JoinQr({ url, size = 168 }: { url: string; size?: number }) {
  const t = useT();
  const [svg, setSvg] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#141c29", light: "#ffffff" } })
      .then((markup) => {
        if (!cancelled) setSvg(markup);
      })
      .catch(() => setSvg(null));
    return () => {
      cancelled = true;
    };
  }, [url]);
  return (
    <div
      role="img"
      aria-label={t("QR code that opens the join page with this game's code")}
      className="overflow-hidden rounded-2xl bg-white p-2 [&_svg]:size-full"
      style={{ width: size, height: size }}
      // The markup is generated locally by the qrcode library from our own URL.
      dangerouslySetInnerHTML={svg ? { __html: svg } : undefined}
    />
  );
}
