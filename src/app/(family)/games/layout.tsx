import "@/components/games/play.css";

/** Scopes Famora Play's game accents to the Playroom routes. */
export default function GamesLayout({ children }: { children: React.ReactNode }) {
  return <div className="famora-play">{children}</div>;
}
