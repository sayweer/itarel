import { MARK_PATH } from "./brand";
import { GuardianCloak } from "./guardian";
import styles from "./patrol.module.css";

/** Yalnızca formun boş kenarlarında gezen nöbetçiler. */
export function Patrol({ away }: { away: boolean }) {
  return (
    <div className={styles.patrol} aria-hidden data-away={away}>
      {[styles.left, styles.right, styles.across].map((lane) => (
        <div key={lane} className={lane}>
          <div className={styles.walk}>
            <Sentry />
          </div>
        </div>
      ))}
    </div>
  );
}

function Sentry() {
  return (
    <svg viewBox="0 0 100 100" focusable="false" strokeLinecap="round" strokeLinejoin="round">
      <ellipse cx="46" cy="95" rx="36" ry="3" fill="currentColor" opacity=".35" />
      <g fill="currentColor">
        <path className={styles.boot} d="M25 79h13l2 6q9 1 7 8H27q-5-1-2-14" />
        <path className={styles.boot} d="M49 79h13l2 6q9 1 7 8H51q-5-1-2-14" />
      </g>
      <g className={styles.step}>
        <g className={styles.spear} stroke="currentColor" strokeWidth="3.5" fill="var(--paper)">
          <path d="M82 87V24M82 4l-8 16 8 7 8-7Z" />
          <path d="M82 12v12" strokeWidth="2" />
          <path d="M82 29q-9 4-21-2l4 7-6 5q13 4 23-3Z" fill="var(--accent)" stroke="none" />
          <path d="M79 30h6m-6 5h6" />
        </g>
        <g transform="translate(9 21) scale(.26)">
          <path fill="var(--paper)" d="M40 95Q128-87 216 95Q326 266 128 230Q-64 266 40 95Z" />
          <path className={styles.front} fill="currentColor" fillRule="evenodd" d={MARK_PATH} />
          <g className={styles.back} stroke="currentColor" strokeWidth="16" fill="var(--paper)">
            <GuardianCloak />
            <path d="M128 25V155" strokeDasharray="12 22" strokeWidth="10" />
          </g>
        </g>
        <path d="M71 71l9-3" stroke="currentColor" strokeWidth="5" />
        <circle cx="82" cy="66" r="5.5" fill="var(--paper)" stroke="currentColor" strokeWidth="3.5" />
      </g>
    </svg>
  );
}
