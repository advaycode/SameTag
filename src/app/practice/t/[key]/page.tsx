import type { Metadata } from "next";

import { HalfPage } from "@/components/half/HalfPage";
import { firstTag } from "@/lib/server/pages";

export const metadata: Metadata = { title: "Your half, practice" };

export default async function Page({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  return <HalfPage tagKey={key} {...await firstTag("practice", key)} />;
}
