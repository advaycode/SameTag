import { pageAt } from "@/lib/client/address";

interface PracticeNoteProps {
  /** What a volunteer would do next, while there is something left to do. */
  task?: string | null;
  /** Nothing was found under the link. In practice that is mostly another browser. */
  unknown?: boolean;
}

/** On every private page of the practice closet, whatever else it says. */
export function PracticeNote({ task = null, unknown = false }: PracticeNoteProps) {
  return (
    <p>
      Practice: nothing here is real.
      {unknown && " Each browser has a practice closet of its own, so a link from there opens nowhere else."}
      {task !== null && (
        <>
          {" "}
          Next, be the volunteer.{" "}
          <a href={`${pageAt("/practice/counter")}#${task}`} target="_blank">
            Open the practice counter
          </a>
          . This page stays open and will say what became of it.
        </>
      )}
    </p>
  );
}
