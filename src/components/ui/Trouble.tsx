import type { UiError } from "@/lib/shared/errors";

import styles from "./ui.module.css";

/** What went wrong and what to do, in one place, read out when it appears. */
export function Trouble({ error }: { error: UiError | null }) {
  return (
    <div role="alert" className={styles.trouble}>
      {error ? (
        <p>
          <strong>{error.title}.</strong> {error.detail}
        </p>
      ) : null}
    </div>
  );
}
