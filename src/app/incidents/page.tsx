import type { Metadata } from "next";
import IncidentsPage from "@/components/incidents/IncidentsPage";

export const metadata: Metadata = {
  title: "Incidents · SAR Mapper",
  description:
    "Publicly documented search and rescue missions, mapped from last known point to where the subject was found.",
};

export default function Page() {
  return <IncidentsPage />;
}
