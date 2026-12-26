import { OwnRail } from "./Own";
import { plain, rail, wall } from "./closet";

/** With no server there is only the practice closet, so that is what the front door opens. */
export default function Page() {
  return <OwnRail wall={wall} plain={plain} data={rail()} />;
}
