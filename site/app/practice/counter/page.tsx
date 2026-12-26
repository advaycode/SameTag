import type { Metadata } from "next";

import { CounterPage } from "@/components/counter/CounterPage";

export const metadata: Metadata = { title: "Practice counter" };

export default function Page() {
  return <CounterPage where="practice" />;
}
