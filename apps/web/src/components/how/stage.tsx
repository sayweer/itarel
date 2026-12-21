"use client";

import { useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { dicts, type Lang } from "@/lib/i18n";
import { Lockup } from "../brand";
import { copy } from "./copy";
import { Guard } from "./guard";
import { ADDR, BAL, MIN, type Caller, type Fx, type Machine, type StampKind, type View } from "./machine";
import styles from "./stage.module.css";

interface TicketProps {
  lang: Lang;
  note: string;
  look: "draft" | "sealed" | "open";
  text: string;
  hex: readonly [string, string, string];
  bars: readonly number[];
  locksClosed: boolean;
  dimmed?: boolean;
  staticTilt?: boolean;
  stamp?: StampKind;
  onClick?: () => void;
}

export function Ticket({
  lang,
  note,
  look,
  text,
  hex,
  bars,
  locksClosed,
  dimmed = false,
  staticTilt = false,
  stamp = null,
  onClick,
}: TicketProps) {
  const c = copy[lang];
  const stampLabel = stamp ? c.stage.stamps[stamp] : null;

  return (
    <div
      className={`${styles.ticketSlot} ${onClick ? styles.ticketInteractive : ""}`}
      onClick={
        onClick
          ? (e) => {
              if (e.button === 0) onClick();
            }
          : undefined
      }
    >
      <div
        className={`${styles.ticket} ${staticTilt ? styles.ticketStatic : ""} ${dimmed ? styles.ticketDimmed : ""}`}
      >
        <div className={styles.ticketFace}>
          <div className={styles.ticketTop}>
            <span className={styles.ticketNote}>{note}</span>
            {look === "sealed" && <span className={styles.sealedTag}>{c.stage.sealedTag}</span>}
          </div>
          {look === "sealed" ? (
            <div className={styles.ticketHex}>
              {hex.map((row, idx) => (
                <span key={idx} className={styles.ticketHexRow}>
                  {row || "—"}
                </span>
              ))}
            </div>
          ) : (
            <p className={styles.ticketText}>{text}</p>
          )}
        </div>
        <div className={styles.ticketStub}>
          <div className={styles.locksGroup}>
            <div className={styles.locksRow}>
              {[1, 2, 3].map((idx) => (
                <span key={idx} className={`${styles.lockPip} ${locksClosed ? styles.lockPipClosed : ""}`}>
                  {idx}
                </span>
              ))}
            </div>
            <span className={styles.locksLabel}>{c.stage.locks}</span>
          </div>
          <div className={styles.barcode}>
            {bars.map((w, idx) => (
              <span key={idx} className={styles.bar} style={{ width: `${Math.max(1, w)}px` }} />
            ))}
          </div>
        </div>
      </div>

      {stampLabel && (
        <span
          className={`${styles.stamp} ${
            stamp === "held"
              ? styles.stampHeld
              : stamp === "noRule"
                ? styles.stampNoRule
                : styles.stampOpened
          }`}
        >
          {stampLabel[0]}
          <br />
          {stampLabel[1]}
        </span>
      )}
    </div>
  );
}

interface StageProps {
  lang: Lang;
  machine: Machine;
  view: View;
  attract: "none" | "glance" | "led";
  onTicket: () => void;
  onGate: () => void;
  onGuard: (idx: 0 | 1 | 2) => void;
}

function callerShort(c: Caller, lang: Lang): string {
  if (c === "author") return copy[lang].callers.author;
  return `${BAL[c]} XLM`;
}

export function Stage({ lang, machine, view, attract, onTicket, onGate, onGuard }: StageProps) {
  const t = dicts[lang];
  const c = copy[lang];
  const [tilt, setTilt] = useState<{ mx: number; my: number }>({ mx: 0, my: 0 });
  const [alertServers, setAlertServers] = useState(false);

  const fx: Fx | null = machine.fx?.name ?? null;
  const fxKey = machine.fx?.n ?? 0;

  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse" || machine.paused) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const mx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    const my = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    setTilt({ mx: Math.max(-1, Math.min(1, mx)), my: Math.max(-1, Math.min(1, my)) });
  };

  const onLeave = () => {
    setTilt({ mx: 0, my: 0 });
    setAlertServers(false);
  };

  const gateText =
    view.gateLine.k === "none"
      ? c.stage.gate.none
      : view.gateLine.k === "idle"
        ? c.stage.gate.idle
        : view.gateLine.k === "low"
          ? c.stage.gate.low(view.gateLine.bal, view.gateLine.min)
          : view.gateLine.k === "enough"
            ? c.stage.gate.enough(view.gateLine.bal, view.gateLine.min)
            : c.stage.gate.author;

  const bubbleText =
    view.guardBubble === "idle"
      ? c.stage.guards.idle
      : view.guardBubble === "gave"
        ? c.stage.guards.gave
        : view.guardBubble === "two"
          ? c.stage.guards.two
          : null;

  const activeCaller: Caller = machine.verdict && !machine.verdict.ok && machine.beat === "knock"
    ? machine.verdict.caller
    : machine.caller;

  const canAlert = machine.grants.length === 0 && !machine.paused;
  const conduit1Tone = !machine.sealed
    ? "idle"
    : machine.verdict
      ? machine.verdict.ok
        ? "ok"
        : "no"
      : "sealed";
  const isBypass = Boolean(machine.beat === "norule" && machine.team);
  const conduit2Tone = isBypass
    ? "idle"
    : machine.read
      ? "ok"
      : machine.grants.length > 0
        ? "sealed"
        : "idle";

  return (
    <div
      className={`${styles.stage} ${machine.paused ? styles.paused : ""}`}
      data-fx={fx ?? undefined}
      data-attract={attract !== "none" ? attract : undefined}
      style={{ "--mx": tilt.mx, "--my": tilt.my } as CSSProperties}
      onPointerMove={onMove}
      onPointerLeave={onLeave}
      aria-hidden="true"
    >
      {/* Lane A: Browser */}
      <div className={`${styles.lane} ${styles.laneBrowser}`}>
        <div className={styles.laneHead}>
          <span className={styles.laneName}>{c.places.browser}</span>
          <span className={styles.laneSub}>
            {machine.beat === "lock" ? c.places.browserAuthor : c.places.browserReader}
          </span>
        </div>

        <div className={styles.browserBody}>
          <Ticket
            lang={lang}
            note={t.land.flowNote}
            look={view.ticketLook}
            text={view.ticketText}
            hex={view.ticketHex}
            bars={view.bars}
            locksClosed={view.locksClosed}
            dimmed={view.ticketDimmed}
            stamp={view.stampInServers ? null : view.stamp}
            onClick={machine.beat === "lock" ? onTicket : undefined}
          />

          <div className={styles.browserSide}>
            <div className={styles.tray}>
              {view.tray.map((piece, idx) => (
                <span key={idx} className={styles.traySlot} data-piece={piece}>
                  {piece === "empty" ? `k${idx + 1}` : piece === "bad" ? `×${idx + 1}` : `✓${idx + 1}`}
                </span>
              ))}
            </div>
            <span className={styles.callerPill}>
              <span className={styles.callerDot} />
              {callerShort(activeCaller, lang)}
            </span>
          </div>
        </div>
      </div>

      {/* Conduit 1: Browser ⇄ Stellar (mobile only) */}
      <div className={styles.conduit} data-tone={conduit1Tone}>
        <span className={styles.conduitLine} />
        <span className={styles.conduitNode} />
        <span className={styles.conduitLine} />
      </div>

      {/* Lane B: Stellar public record & gate */}
      <div
        className={`${styles.lane} ${styles.laneChain}`}
        onPointerEnter={canAlert ? () => setAlertServers(true) : undefined}
        onPointerLeave={canAlert ? () => setAlertServers(false) : undefined}
      >
        <div className={styles.laneHead}>
          <span className={styles.laneName}>{c.places.chain}</span>
          <span className={styles.laneSub}>{c.places.chainNote}</span>
        </div>

        <div className={styles.chainBody}>
          <div className={styles.boardSlips}>
            {machine.sealed ? (
              <>
                <div className={styles.paperSlip}>
                  <span className={styles.slipPin} />
                  <p className={styles.slipTag}>{c.stage.record}</p>
                  <p className={styles.slipSub}>{t.land.flowNote}</p>
                  <p className={styles.slipSub}>
                    {c.stage.by} {ADDR.author}
                  </p>
                  <p className={styles.slipSub}>{c.stage.size(view.bodyBytes)}</p>
                  <p className={styles.slipSub}>{view.ticketHex[0]}</p>
                </div>
                {machine.grants.slice(-1).map((g) => (
                  <div key={g} className={`${styles.paperSlip} ${styles.passSlip}`}>
                    <p className={styles.slipTag}>
                      {c.stage.pass} {ADDR[g]}
                    </p>
                    <p className={styles.slipSub}>{c.stage.passTtl}</p>
                  </div>
                ))}
                {machine.opens > 0 &&
                  machine.grants
                    .filter((g) => g !== "author")
                    .slice(-1)
                    .map((g) => (
                      <p key={`open-${g}`} className={styles.openedLine}>
                        {c.stage.openedBy} {ADDR[g]}
                      </p>
                    ))}
              </>
            ) : (
              <div className={styles.slipEmpty}>{c.stage.record}</div>
            )}
          </div>

          <div
            className={`${styles.gateWrap} ${machine.beat === "knock" ? styles.gateInteractive : ""}`}
            onClick={
              machine.beat === "knock"
                ? (e) => {
                    if (e.button === 0) onGate();
                  }
                : undefined
            }
          >
            <div className={styles.gate} data-tone={view.gateTone}>
              <span className={styles.gateLed} />
              <span className={styles.rulePlate}>
                <span className={styles.bolt} />
                {c.stage.rule(MIN)}
                <span className={styles.bolt} />
              </span>
              <div className={styles.oled}>
                <p className={styles.oledLine1}>{gateText}</p>
                {view.showOpens && <p className={styles.oledLine2}>{c.stage.gate.opens(machine.opens)}</p>}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Conduit 2: Stellar ⇄ Key servers (mobile only) */}
      <div className={styles.conduit} data-tone={conduit2Tone} data-bypass={isBypass ? "true" : undefined}>
        <span className={styles.conduitLine} />
        {isBypass ? (
          <span className={styles.conduitBadge}>
            ✕ {c.stage.notes.gate} · {c.stage.notes.counter(machine.opens)}
          </span>
        ) : (
          <span className={styles.conduitNode} />
        )}
        <span className={styles.conduitLine} />
      </div>

      {/* Lane C: Key servers & guards */}
      <div
        className={`${styles.lane} ${styles.laneServers}`}
        onPointerEnter={canAlert ? () => setAlertServers(true) : undefined}
        onPointerLeave={canAlert ? () => setAlertServers(false) : undefined}
      >
        <div className={styles.laneHead}>
          <div className={styles.laneTopRow}>
            <span className={styles.laneName}>{c.places.servers}</span>
            <Lockup className={styles.serversLockup} />
          </div>
          <span className={styles.laneSub}>{c.places.serversNote}</span>
        </div>

        <div className={styles.serversBody}>
          <div className={styles.guardsRow}>
            {([0, 1, 2] as const).map((idx) => (
              <Guard
                key={idx}
                n={(idx + 1) as 1 | 2 | 3}
                pose={view.guardPoses[idx]!}
                piece={view.guardPieces[idx]!}
                alert={alertServers && canAlert && idx === 0}
                paused={machine.paused}
                interactive={machine.beat === "break"}
                onClick={machine.beat === "break" ? () => onGuard(idx) : undefined}
              />
            ))}
          </div>

          {machine.beat === "break" && (
            <p className={styles.tapGuardHint}>
              {lang === "tr" ? "Bekçilere dokun: dürüst / susuyor / yalan" : "Tap a guard: honest / silent / lying"}
            </p>
          )}

          {view.peekText && (
            <div className={styles.peekWrap}>
              {view.stampInServers && view.stamp && (
                <span className={`${styles.stamp} ${styles.stampNoRule}`}>
                  {c.stage.stamps[view.stamp][0]}
                  <br />
                  {c.stage.stamps[view.stamp][1]}
                </span>
              )}
              <p className={styles.peekWindow}>{view.peekText}</p>
            </div>
          )}

          {view.showNoRuleNotes && (
            <div className={styles.noRuleNotes}>
              <span>← {c.stage.notes.gate}</span>
              <span>{c.stage.notes.counter(machine.opens)}</span>
            </div>
          )}

          {bubbleText && <p className={styles.bubble}>{bubbleText}</p>}
        </div>
      </div>

      {/* Flyers animation layer (remounts per action key) */}
      {fx && (
        <div key={fxKey} className={styles.flyers}>
          {fx === "seal" && <span className={`${styles.flyer} ${styles.flyerParcel} ${styles.fxSealParcel}`}>{c.stage.sealedTag}</span>}
          {(fx === "knockNo" || fx === "knockYes") && (
            <span className={`${styles.flyer} ${styles.flyerCaller} ${styles.fxKnockCaller}`}>{callerShort(activeCaller, lang)}</span>
          )}
          {fx === "open" && (
            <>
              <span className={`${styles.flyer} ${styles.flyerPiece} ${styles.fxPiece1}`}>k1</span>
              <span className={`${styles.flyer} ${styles.flyerPiece} ${styles.fxPiece2}`}>k2</span>
              <span className={`${styles.flyer} ${styles.flyerPiece} ${styles.fxPiece3}`}>k3</span>
            </>
          )}
          {fx === "norule" && <span className={`${styles.flyer} ${styles.flyerParcel} ${styles.fxNoRuleParcel}`}>{c.stage.sealedTag}</span>}
        </div>
      )}
    </div>
  );
}
