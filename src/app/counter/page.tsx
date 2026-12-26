import type { Metadata } from "next";

import { CounterPage } from "@/components/counter/CounterPage";

export const metadata: Metadata = { title: "Counter" };

export default function Page() {
  return <CounterPage where="closet" />;
}
