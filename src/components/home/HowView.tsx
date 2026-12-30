import Link from "next/link";

import { Steps } from "../ui/Step";
import ui from "../ui/ui.module.css";
import styles from "./home.module.css";

/**
 * What this is, for somebody who has never heard of it: one line, and four
 * steps. Beside it hangs the tag that it is all about.
 */
export function HowView({ practice, close }: { practice: boolean; close: () => void }) {
  return (
    <>
      <h2 className={styles.deal}>
        <span>Take a coat.</span> <span>Bring a small one.</span>
      </h2>
      <Steps />
      <p className={styles.off}>
        <button type="button" className={ui.go} onClick={close}>
          See the coats
        </button>
        {practice ? (
          <span>Demo closet: AI-made people, our own 3D coats.</span>
        ) : (
          <Link className={ui.plain} href="/practice">
            Try it in the practice closet
          </Link>
        )}
      </p>
    </>
  );
}
