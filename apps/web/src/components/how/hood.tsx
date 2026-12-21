"use client";

import { useState } from "react";
import { isTestnet, itarelConfig } from "@/lib/config";
import { dicts, type Lang } from "@/lib/i18n";
import { CopyButton } from "../ui";
import { copy } from "./copy";
import { toHex } from "./crypto";
import { useMachine } from "./machine";
import styles from "./sections.module.css";

type PartKey = "magic" | "threshold" | "ids" | "nonce" | "pieces" | "commit" | "body";

const SEGMENTS: readonly {
  readonly key: PartKey;
  readonly flex: number;
  readonly color: string;
  readonly start: number;
  readonly end: number;
}[] = [
  { key: "magic", flex: 4, color: "var(--cream)", start: 0, end: 4 },
  { key: "threshold", flex: 2, color: "var(--lilac)", start: 4, end: 6 },
  { key: "ids", flex: 96, color: "rgb(255 200 61 / 0.65)", start: 6, end: 102 },
  { key: "nonce", flex: 96, color: "var(--orange)", start: 102, end: 198 },
  { key: "pieces", flex: 96, color: "var(--sun)", start: 198, end: 294 },
  { key: "commit", flex: 32, color: "var(--cream)", start: 294, end: 326 },
  { key: "body", flex: 64, color: "var(--seal-text)", start: -1, end: -1 },
];

export function Hood({ lang }: { lang: Lang }) {
  const t = dicts[lang];
  const c = copy[lang];
  const machine = useMachine();
  const [selected, setSelected] = useState<PartKey>("pieces");

  const seg = SEGMENTS.find((s) => s.key === selected) ?? SEGMENTS[4]!;
  const [partName, rawSize, partDesc] = c.hood.parts[seg.key];
  const partSize =
    seg.key === "body"
      ? machine.sealed
        ? c.hood.bodySize(machine.sealed.sealed.length)
        : "AES-256-GCM"
      : rawSize;

  const sampleHex = machine.sealed
    ? seg.key === "body"
      ? toHex(machine.sealed.sealed.slice(0, 8))
      : toHex(machine.sealed.header.slice(seg.start, Math.min(seg.end, seg.start + 8)))
    : null;

  const rulePlates = [
    t.condTypes.balance,
    t.condTypes.anyOf,
    t.condTypes.timeAfter,
    t.condTypes.timeBefore,
    t.condTypes.role,
    t.condTypes.authorized,
  ];

  const showContracts = Boolean(itarelConfig.engineId && itarelConfig.registryId);

  return (
    <section className={styles.band} aria-labelledby="how-hood-title">
      <p className={`hand ${styles.hoodKicker}`}>{c.hood.kicker}</p>
      <h2 id="how-hood-title" className="section-title mt-2 text-white">
        {c.hood.title}
      </h2>
      <p className={styles.hoodLede}>{machine.sealed ? c.hood.lede : c.hood.ledeEmpty}</p>

      <div className={styles.hoodPanel}>
        <div className={styles.rulerWrap} role="group" aria-label={c.hood.title}>
          {SEGMENTS.map((s) => {
            const [label] = c.hood.parts[s.key];
            return (
              <button
                key={s.key}
                type="button"
                aria-pressed={selected === s.key}
                onClick={() => setSelected(s.key)}
                className={styles.rulerSeg}
                style={{
                  flex: `${s.flex} 1 58px`,
                  backgroundColor: s.color,
                  marginLeft: s.key === "body" ? "8px" : undefined,
                }}
              >
                <span className="truncate max-w-full">{label}</span>
              </button>
            );
          })}
        </div>

        <div className={styles.rulerDetail}>
          <div className={styles.rulerHead}>
            <span className={styles.rulerName}>{partName}</span>
            <span className={styles.rulerSize}>{partSize}</span>
          </div>
          <p className={styles.rulerDesc}>{partDesc}</p>
          {sampleHex && <p className={styles.rulerHex}>{sampleHex}…</p>}
        </div>

        <div className={styles.hoodCols}>
          <div>
            <h3 className={styles.subTitle}>{c.hood.rulesTitle}</h3>
            <div className={styles.plates}>
              {rulePlates.map((label) => (
                <span key={label} className={styles.plate}>
                  {label}
                </span>
              ))}
            </div>
            <p className={styles.rulesBody}>
              {c.hood.rulesBody} {t.creatorAlways}
            </p>
          </div>

          <div>
            <h3 className={styles.subTitle}>{c.hood.factsTitle}</h3>
            <dl className={styles.facts}>
              {c.hood.facts.map(([k, v]) => (
                <div key={k} className={styles.factRow}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>

        {showContracts && (
          <div className={styles.contracts}>
            <h3 className={styles.subTitle}>
              {isTestnet ? c.hood.contracts : "Stellar"}
            </h3>
            <div className={styles.contractRow}>
              <div className={styles.contractMeta}>
                <span className={styles.contractLabel}>{c.hood.engine}</span>
                <span className={styles.contractId}>{itarelConfig.engineId}</span>
              </div>
              <CopyButton text={itarelConfig.engineId} label={c.hood.copy} done={c.hood.copied} />
            </div>
            <div className={styles.contractRow}>
              <div className={styles.contractMeta}>
                <span className={styles.contractLabel}>{c.hood.registry}</span>
                <span className={styles.contractId}>{itarelConfig.registryId}</span>
              </div>
              <CopyButton text={itarelConfig.registryId} label={c.hood.copy} done={c.hood.copied} />
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
