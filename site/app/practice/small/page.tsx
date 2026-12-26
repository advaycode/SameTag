import type { Metadata } from "next";

import { OwnSmall } from "../../Own";
import { plain, small, wall } from "../../closet";

export const metadata: Metadata = { title: "For a child, practice" };

export default function Page() {
  return <OwnSmall wall={wall} plain={plain} data={small()} />;
}
