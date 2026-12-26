import type { Metadata } from "next";

import { HomePage } from "@/components/home/HomePage";
import { firstRail } from "@/lib/server/pages";

export const metadata: Metadata = { title: "Practice" };

export default async function Page() {
  return <HomePage {...await firstRail("practice")} />;
}
