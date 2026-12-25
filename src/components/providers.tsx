"use client";

import * as React from "react";
import { ThemeProvider as NextThemesProvider } from "next-themes";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "sonner";
import { LocaleProvider } from "@/lib/i18n/client";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/types";

// next-themes renders an inline <script> for theme bootstrapping, which React 19
// flags in dev ("Encountered a script tag while rendering React component"). It
// is intentional and functional; silence only that message in development.
if (
  process.env.NODE_ENV === "development" &&
  typeof window !== "undefined"
) {
  const originalError = console.error;
  console.error = (...args: unknown[]) => {
    if (
      typeof args[0] === "string" &&
      args[0].includes(
        "Encountered a script tag while rendering React component",
      )
    ) {
      return;
    }
    originalError.apply(console, args);
  };
}

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: false,
        retry: 1,
      },
    },
  });
}

export function Providers({
  children,
  locale,
  messages,
  nonce,
}: {
  children: React.ReactNode;
  locale: Locale;
  messages: Messages;
  /** Lets the small theme script run under the page's security policy. */
  nonce?: string;
}) {
  const [queryClient] = React.useState(makeQueryClient);

  return (
    <LocaleProvider locale={locale} messages={messages}>
      <NextThemesProvider
        attribute="class"
        defaultTheme="system"
        enableSystem
        disableTransitionOnChange
        nonce={nonce}
      >
        <QueryClientProvider client={queryClient}>
          <TooltipProvider delayDuration={200}>
            {children}
            <Toaster position="bottom-right" richColors closeButton />
          </TooltipProvider>
        </QueryClientProvider>
      </NextThemesProvider>
    </LocaleProvider>
  );
}