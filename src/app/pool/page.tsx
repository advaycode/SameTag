import type { Metadata } from "next";

import { PoolPage } from "@/components/pool/PoolPage";
import { firstPool } from "@/lib/server/pages";

export const metadata: Metadata = { title: "Coat pool" };

export default async function Page() {
  return <PoolPage {...await firstPool("closet")} />;
}
