import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Famora",
    short_name: "Famora",
    start_url: "/",
    display: "standalone",
    background_color: "#f5f5f1",
    theme_color: "#3f684f",
    icons: [
      { src: "/famora-logo.png", sizes: "192x192", type: "image/png" },
      { src: "/icon.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
