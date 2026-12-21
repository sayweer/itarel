"use client";

import { Guardian, GuardianCloak } from "../guardian";
import type { GuardPose, PieceState } from "./machine";
import styles from "./stage.module.css";

interface GuardProps {
  n: 1 | 2 | 3;
  pose: GuardPose;
  piece: PieceState;
  alert: boolean;
  paused: boolean;
  interactive?: boolean;
  onClick?: () => void;
}

export function Guard({ n, pose, piece, alert, paused, interactive = false, onClick }: GuardProps) {
  const showBob = pose === "rest" && !paused;
  return (
    <div
      className={`${styles.guardWrap} ${showBob ? styles.guardBob : ""} ${interactive ? styles.guardInteractive : ""}`}
      data-n={n}
      data-pose={pose}
      data-alert={alert ? "true" : undefined}
      onClick={
        interactive
          ? (e) => {
              if (e.button === 0) onClick?.();
            }
          : undefined
      }
    >
      <div className={styles.guardFigure}>
        <div className={styles.guardInner}>
          <div className={styles.guardFace}>
            <Guardian className="h-full w-full" resting={paused || pose !== "rest"} />
            <svg viewBox="0 0 256 242" className="pointer-events-none absolute inset-0" stroke="currentColor" strokeWidth="10" strokeLinecap="round" aria-hidden>
              {[false, true].map((right) => (
                <g key={String(right)} transform={right ? "translate(256 0) scale(-1 1)" : undefined}>
                  <g className={styles.guardPaw}>
                    <path
                      fill="var(--cream)"
                      stroke="#0a0a0c"
                      d="M49 159Q29 147 40 122L64 80C72 66 89 72 85 87L89 80C99 65 116 76 108 92L105 98C118 90 127 104 119 117L100 151Q80 179 49 159Z"
                    />
                    <path fill="none" stroke="#0a0a0c" d="M85 87L72 109M105 98L91 120" strokeWidth="7" />
                  </g>
                </g>
              ))}
            </svg>
          </div>
          <svg
            className={styles.guardHood}
            viewBox="0 0 256 242"
            stroke="#0a0a0c"
            strokeWidth="12"
            fill="var(--cream)"
            strokeLinejoin="round"
            aria-hidden
          >
            <GuardianCloak />
            <path d="M128 15V182" strokeDasharray="9 9" strokeWidth="6" />
          </svg>
        </div>

        <div className={styles.guardBoots} aria-hidden>
          <span className={styles.boot} />
          <span className={styles.boot} />
        </div>

        <svg className={styles.spear} viewBox="0 0 28 88" fill="none" aria-hidden>
          <line x1="12" y1="14" x2="12" y2="86" stroke="var(--cream)" strokeWidth="2.8" strokeLinecap="round" />
          <polygon points="12,1 6,15 18,15" fill="var(--cream)" />
          <path d="M12 16L27 22.5L12 31Z" fill="var(--sun)" stroke="#0a0a0c" strokeWidth="1.2" />
          <text x="16.4" y="26.5" fontSize="9.5" fontWeight="900" fill="#0a0a0c" textAnchor="middle" fontFamily="var(--font-mono)">
            {n}
          </text>
        </svg>
      </div>

      <span className={styles.pieceChip} data-piece={piece}>
        <svg width="8" height="9" viewBox="0 0 12 14" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
          <rect x="2" y="6" width="8" height="6.5" rx="1.5" />
          <path d="M4 6V4a2 2 0 1 1 4 0v2" />
        </svg>
        {piece === "bad" ? `×${n}` : `k${n}`}
      </span>
    </div>
  );
}
