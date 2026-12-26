import type { Metadata } from "next";

import { OwnRail } from "../Own";
import { plain, rail, wall } from "../closet";

export const metadata: Metadata = { title: "Practice" };

export default function Page() {
  return <OwnRail wall={wall} plain={plain} data={rail()} />;
}
