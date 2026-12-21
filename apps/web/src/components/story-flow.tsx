"use client";

import { useEffect, useRef, useState } from "react";
import type { Lang } from "@/lib/i18n";
import { LogoMark } from "./brand";
import { clamp01, smooth } from "./film/beats";
import { useFilm } from "./film/provider";
import { RULES, setRule, setScenario, setWallet, storyBal, storyOk, useStory, WALLETS } from "./film/story";
import s from "./story-flow.module.css";

const stops = [0.28, 0.5, 0.77];

// All three tracks (type, handset and pass) are driven by the same reversible playhead.
function draw(stage: HTMLElement, p: number) {
  const cue = (a: number, b: number) => smooth(a, b, p);
  const vars: Record<string, number> = {
    zoom: cue(0.02, 0.2),
    title: 1 - cue(0.12, 0.167),
    spread: cue(0, 0.12),
    open: cue(0, 0.138),
    count: cue(0.135, 0.225),
    enter: cue(0.155, 0.25),
    macro: cue(0.335, 0.465),
    depart: cue(0.545, 0.68),
    ticket: cue(0.59, 0.71),
    scan: cue(0.68, 0.76),
    leave: cue(0.795, 0.865),
    flood: cue(0.838, 0.902),
    iris: cue(0.902, 0.987),
  };
  const roll = cue(0.36, 0.44) + cue(0.575, 0.655);
  vars.roll = roll;
  for (const [name, value] of Object.entries(vars)) {
    stage.style.setProperty("--" + name, value.toFixed(4));
  }
  if (p < 0.19) return -1;
  return p > 0.844 ? stops.length : Math.round(roll);
}

function Handset({ tr, bal, min }: { tr: boolean; bal: number; min: number }) {
  const ok = bal >= min;
  const address = bal === 250 ? "GB7M ··· K2QX" : bal === 100 ? "GCX4 ··· WZRL" : "G2X9 ··· 8P4L";
  return (
    <div className={s.phone} aria-hidden>
      <div className={s.screen}>
        <div className={s.status}>
          19:00
          <svg width="18%" viewBox="0 0 60 14" fill="currentColor">
            <path d="M0 13V9h3v4zm5 0V7h3v6zm5 0V4h3v9zm5 0V1h3v12z" />
            <rect x="34" y="2" width="23" height="11" rx="3" fill="none" stroke="currentColor"/>
            <rect x="36" y="4" width="19" height="7" rx="1.4"/>
          </svg>
        </div>
        <div className={s.walletTitle}>{tr ? "Cüzdanım" : "My wallet"} <span>•••</span></div>
        <div className={s.banknote}>
          <svg className={s.wave} viewBox="0 0 300 190" fill="none" stroke="currentColor" strokeWidth=".75">
            {Array.from({ length: 32 }, (_, i) => (
              <path key={i} d={`M-10 ${114+i*3} C100 ${250-i*3} 166 ${-100+i*11} 318 ${53+i*1.9}`} />
            ))}
          </svg>
          <span>Stellar</span>
          <svg className={s.stellar} viewBox="0 0 40 40" fill="none" stroke="currentColor" strokeWidth="3">
            <path d="M7 22A13 13 0 0 1 29 10M33 18A13 13 0 0 1 11 30M2 25 38 7M2 33 38 15"/>
          </svg>
          <strong>{bal} <small>XLM</small></strong>
          <code>{address}</code>
        </div>
        <div className={s.request}>
          <LogoMark className={s.mark} />
          <b>{tr ? "Kulis daveti" : "Backstage pass"}</b>
          <small>itarel · Stellar testnet</small>
          <div className={s.check}>
            <div>{tr ? "Gereken bakiye" : "Required balance"}<b>{min}+ XLM</b></div>
            <div>{tr ? "Cüzdanın" : "Your wallet"}<b>{bal} XLM</b></div>
            <span data-ok={ok}>{ok ? (tr ? "✓  Şart sağlandı" : "✓  Rule met") : (tr ? "×  Bakiye yetersiz" : "×  Below minimum")}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function Pass({ tr, ok }: { tr: boolean; ok: boolean }) {
  return (
    <div className={s.pass} aria-hidden>
      <div className={s.stub}><LogoMark className={s.mark} /> ITAREL <span>№ 001</span></div>
      <strong>{tr ? "Kulis" : "Backstage"}</strong>
      <div className={s.gate}>{tr ? "CUMARTESİ" : "SATURDAY"} <i/> 19:00 <i/> {tr ? "B KAPISI" : "GATE B"}</div>
      <div className={s.perforation}/>
      <div className={s.secret} data-ok={ok}>
        {ok && <><span>{tr ? "Kapı şifresi" : "Door code"}</span><b>4471</b></>}
        <div className={s.cipher}>
          91f2 0c44 7af8 9a20 3b3e<br/>f210 6b7a 9e3d 01c4 b8a2<br/>
          7c44 d912 e50b 2fa9 61ce<br/>3b9a 0e77 8f21 c4d5 a06f
        </div>
      </div>
      <div className={s.barcode}/>
    </div>
  );
}

export function StoryFlow({ lang }: { lang: Lang }) {
  const tr = lang === "tr";
  const mode = useFilm();
  const story = useStory();
  const bal = storyBal(story);
  const ok = storyOk(story);
  const section = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(-1);
  const [manual, setManual] = useState(0);

  useEffect(() => {
    const root = section.current!;
    const canvas = stage.current!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let last = -1;
    const update = () => {
      frame = 0;
      const { top, height } = root.getBoundingClientRect();
      const p = reduced.matches ? stops[manual] : clamp01(-top / Math.max(1, height - canvas.offsetHeight));
      if (last === p) return;
      last = p;
      setActive(draw(canvas, p));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    reduced.addEventListener("change", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      reduced.removeEventListener("change", schedule);
    };
  }, [manual]);

  function jump(i: number) {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setManual(i);
      return;
    }
    const { top, height } = section.current!.getBoundingClientRect();
    window.scrollTo({ top: scrollY + top + stops[i] * (height - stage.current!.offsetHeight), behavior: "smooth" });
  }

  const steps = [
    {
      name: tr ? "Cüzdan" : "Wallet",
      title: tr ? "Cüzdanını seç." : "Pick a wallet.",
      body: tr ? "Bir bakiye seç. Gerçek bir davette tek imzayla cüzdanın sana ait olduğunu kanıtlarsın." : "Try a sample balance. On a real link, one signature proves the wallet is yours.",
      value: bal,
    },
    {
      name: tr ? "Erişim kuralı" : "Access rule",
      title: tr ? "Sınırı belirle." : "Set the limit.",
      body: tr ? `Davet için minimum bakiyeyi seç. Cüzdanında ${bal} XLM var.` : `How much XLM should it take to open the pass? Your wallet holds ${bal} XLM.`,
      value: `${story.min}+`,
    },
    {
      name: tr ? "Kulis daveti" : "Backstage pass",
      title: ok ? (tr ? "İçeridesin." : "You’re in.") : (tr ? "Kapı kapalı." : "No entry."),
      body: ok
        ? (tr ? `${bal} XLM, ${story.min} XLM şartını karşılıyor. Cüzdanın daveti açtı. Kapı şifren 4471.` : `Your ${bal} XLM meets the ${story.min} XLM minimum. The pass opens to reveal door code 4471.`)
        : (tr ? `${story.min} XLM gerekiyor. ${bal} XLM ile davet şifreli kalır. Başka bir cüzdan dene.` : `The pass needs ${story.min} XLM. With ${bal} XLM it stays encrypted. Try another wallet.`),
      value: ok ? (tr ? "Açık" : "Open") : (tr ? "Kilitli" : "Locked"),
    },
  ];

  return (
    <section ref={section} id="story" data-chapter className={s.story} aria-labelledby="story-title">
      {/* Wake the background film just before the ribbon opens onto the laptop shot. */}
      <div data-shot="noise" className={s.landing} aria-hidden />
      <div className={s.stage} ref={stage}>
        {mode !== "3d" && <div className={s.fallback} aria-hidden><LogoMark className={s.badge} /></div>}
        <h2 className={s.heading} id="story-title">
          <span className={s.upper}>
            <em className="hand">{tr ? "Nasıl işler?" : "How it works"}</em>
            {tr ? <>Link herkeste<br/>olabilir.</> : <>Anyone can hold<br/>the link.</>}
          </span>{" "}
          <span className={s.lower}>
            {tr ? <>Yalnızca doğru<br/>cüzdan açar.</> : <>Only the right<br/>wallet opens it.</>}
          </span>
        </h2>
        <button type="button" className={s.start} inert={active !== -1} onClick={() => jump(0)}>
          {tr ? "Kaydırıp dene" : "Scroll to try"}
          <svg aria-hidden width="16" height="20" viewBox="0 0 16 20" fill="none" stroke="currentColor" strokeWidth="1.6">
            <path d="M8 2v15m-6-6 6 6 6-6" />
          </svg>
        </button>
        <div className={s.visual}><Handset tr={tr} bal={bal} min={story.min}/><Pass tr={tr} ok={ok}/></div>
        <div className={s.ribbon}>
          <div className={s.reel} aria-hidden>
            <div className={s.introMark}><LogoMark className={s.ribbonLogo} /></div>
            {steps.map(({ value }, i) => (
              <div key={i} className={s.number}>
                <b>{value}</b>{i < 2 && <span>XLM</span>}
              </div>
            ))}
          </div>
        </div>
        <div className={s.captions}>
          {steps.map(({ name, title, body }, i) => (
            <div key={name} inert={active !== i} className={s.copy} style={{ "--i": i } as React.CSSProperties}>
              <div className={s.head}>
                <span className="hand">{name}</span>
                <h3>{title}</h3>
              </div>
              <div className={s.bottom}>
                <p aria-live={i === 2 ? "polite" : undefined}>{body}</p>
                <div className={s.choices} role="group" aria-label={i === 1 ? steps[1].name : steps[0].name}>
                  {(i === 1 ? RULES : WALLETS).map(n => (
                    <button type="button" key={n} aria-pressed={n === (i === 1 ? story.min : bal)}
                      onClick={() => {
                        setScenario("holders");
                        if (i === 1) setRule(n);
                        else setWallet(n);
                      }}>
                      {n}{i === 1 && "+"} XLM
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ))}
          <nav className={s.nav} aria-label={tr ? "Örnek adımları" : "Demo steps"} inert={active < 0 || active >= steps.length}>
            {steps.map(({name}, i) => (
              <button type="button" key={name} aria-label={name} aria-current={i === active ? "step" : undefined} onClick={() => jump(i)}>0{i+1}</button>
            ))}
          </nav>
        </div>
      </div>
    </section>
  );
}
