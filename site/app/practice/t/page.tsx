import type { Metadata } from "next";

import { wall } from "../../closet";
import { YourHalf } from "./YourHalf";

export const metadata: Metadata = { title: "Your half, practice" };

/** One file for every half there will ever be. Whose it is stands after the #. */
export default function Page() {
  return <YourHalf wall={wall} />;
}
