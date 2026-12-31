import ui from "./ui.module.css";

interface PickupProps {
  practice: boolean;
  /** In the closet's own words. null: it has not said. */
  place: string | null;
}

/** Where a coat waits for somebody, and when they can come for it. */
export function Pickup({ practice, place }: PickupProps) {
  if (practice) return <p>Demo: a real closet shows its address and hours here.</p>;
  return place === null ? null : (
    <p className={ui.text}>
      Where and when: <strong>{place}</strong>
    </p>
  );
}
