import type { HungDTO } from "@/lib/shared/contract";
import { COAT_PATH, COAT_SIZE } from "@/lib/tag/shape";

/** A coat on its own. Without a picture it is the coat from the tag, in its own colour. No title: its name stands beside it. */
export function CoatPicture({ hung, title, color, className }: { hung: HungDTO | null; title: string; color: string; className?: string }) {
  if (!hung) {
    const said = title ? ({ role: "img", "aria-label": `${title}, no picture` } as const) : { "aria-hidden": true };
    return (
      <svg className={className} viewBox={`${-COAT_SIZE.width / 2} 0 ${COAT_SIZE.width} ${COAT_SIZE.height}`} preserveAspectRatio="xMidYMin meet" {...said}>
        <path d={COAT_PATH} fill={color} />
      </svg>
    );
  }
  return <img className={className} src={hung.url} width={hung.width} height={hung.height} alt={title} loading="lazy" decoding="async" />;
}
