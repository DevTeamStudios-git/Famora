import { redirect } from "next/navigation";

export const metadata = { title: "Personal Agenda" };

export default function TempoAgendaPage() {
  redirect("/agenda/personal");
}
