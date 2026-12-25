"use client";

import Link from "next/link";
import { useState } from "react";
import { dicts, type Lang } from "@/lib/i18n";
import { LogoMark } from "./brand";
import { toCipher } from "./journey";
import s from "./holders-feed.module.css";

/** Örnek kanala bakan sahibin bakiyesi (`land.feed.in` ile aynı). */
const HELD = 120;

/**
 * Topluluklar ne gönderir: aynı duyuru kanalı, iki gözle. Başlıklar herkese aynıdır; anahtar
 * değişince yalnızca kilitli kısım açılır ya da kapanır.
 */
export function HoldersFeed({ lang }: { lang: Lang }) {
  const f = dicts[lang].land.feed;
  const [holder, setHolder] = useState(false);
  return (
    <section className={s.section} aria-labelledby="feed-title">
      <div className={s.wrap}>
        <div className={s.side}>
          <h2 id="feed-title">{f.title}</h2>
          <p>{f.lede}</p>
          <div role="group" aria-label={f.view} className={s.view} data-holder={holder}>
            <button type="button" aria-pressed={!holder} onClick={() => setHolder(false)}>{f.out}</button>
            <button type="button" aria-pressed={holder} onClick={() => setHolder(true)}>{f.in}</button>
          </div>
        </div>
        <div className={s.channel}>
          <p className={s.name}><LogoMark className="h-5 w-auto" /> {f.channel}</p>
          <ol aria-live="polite">
            {f.posts.map((post, i) => {
              const open = holder && HELD >= post.min;
              const content = "file" in post ? post.file! : post.body!;
              return (
                <li key={post.title} style={{ "--i": i } as React.CSSProperties}>
                  <span className={s.when}>{post.when}</span>
                  <div className={s.post} data-open={open}>
                    <h3>{post.title}</h3>
                    <div className={s.body}>
                      <p className={s.plain}>
                        {content}
                        {"size" in post && <span> {post.size}</span>}
                      </p>
                      <p className={s.cipher} aria-hidden>{toCipher(content)}</p>
                    </div>
                    <p className={s.rule}>
                      <span>{open ? `✓ ${f.opened}` : f.needs(post.min)}</span>
                      {"until" in post && <span>{post.until}</span>}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
          <Link href="/app#lock" className={s.cta}>{f.cta}</Link>
        </div>
      </div>
    </section>
  );
}
