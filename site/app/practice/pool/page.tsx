import type { Metadata } from "next";

import { OwnPool } from "../../Own";
import { plain, wall } from "../../closet";

export const metadata: Metadata = { title: "Coat pool, practice" };

export default function Page() {
  return <OwnPool wall={wall} plain={plain} />;
}
