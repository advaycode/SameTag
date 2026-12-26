import type { Metadata } from "next";

import { SmallPage } from "@/components/small/SmallPage";
import { firstSmall } from "@/lib/server/pages";

export const metadata: Metadata = { title: "For a child, practice" };

export default async function Page() {
  return <SmallPage {...await firstSmall("practice")} />;
}
