"use client";

import { useState } from "react";
import { errorKey } from "@/lib/browser";
import { demo } from "@/lib/config";
import { demoClient, demoReady, fundJob, jobStep, newActor, txUrl, type Actor } from "@/lib/demo";
import { dicts, type Lang } from "@/lib/i18n";
import { track } from "@/lib/track";
import { posterSvg, svgUrl } from "../poster";
import { Sealed, sampleBytes } from "../sealed";
import { Button, ErrorLine } from "../ui";
import { copy } from "./copy";
import { DemoHead, DemoNote, Progress, REPO } from "./parts";

/*
  Emanet denemesi: ziyaretçi alıcıyı, tasarımcıyı ve hakemi oynar. Her düğme gerçek bir testnet
  işlemidir; "Açmayı dene" SDK'nın gerçek açma akışıdır ve kararı emanet sözleşmesi verir.
*/

const ROLES = ["buyer", "seller", "arbiter"] as const;
type Role = (typeof ROLES)[number];
type Status = "funded" | "paid" | "disputed" | "refunded";
type Act = "release" | "dispute" | "pay" | "refund";
type View = "locked" | "refused" | { url: string };

const ACTS: Partial<Record<Status, { by: Role; act: Act; next: Status }[]>> = {
  funded: [
    { by: "buyer", act: "release", next: "paid" },
    { by: "buyer", act: "dispute", next: "disputed" },
  ],
  disputed: [
    { by: "arbiter", act: "pay", next: "paid" },
    { by: "arbiter", act: "refund", next: "refunded" },
  ],
};

interface Run {
  people: Record<Role, Actor>;
  job: Uint8Array;
  policyId: string;
  sealed: Uint8Array;
}
interface Entry {
  text: string;
  hash?: string;
}
const PREVIEW = sampleBytes(4);
const LOCKED: Record<Role, View> = { buyer: "locked", seller: "locked", arbiter: "locked" };

export function EscrowDemo({ lang }: { lang: Lang }) {
  const c = copy[lang].escrow;
  const errors = dicts[lang].errors;
  const [name, setName] = useState(c.nameDefault);
  const [step, setStep] = useState<number | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [status, setStatus] = useState<Status>("funded");
  const [views, setViews] = useState(LOCKED);
  const [log, setLog] = useState<Entry[]>([]);
  /** Süren iş: aynı hesabın iki işlemi üst üste binmesin diye bir seferde tek düğme çalışır. */
  const [busy, setBusy] = useState<Role | Act | null>(null);
  const [error, setError] = useState("");

  const add = (text: string, hash?: string) => setLog((l) => [...l, { text, hash }]);
  const guard = async (work: () => Promise<void>) => {
    setError("");
    try {
      await work();
    } catch (e) {
      console.error(e);
      setError(errors[errorKey(e)]);
    }
  };

  const start = () =>
    guard(async () => {
      setLog([]);
      setViews(LOCKED);
      setStatus("funded");
      try {
        setStep(0);
        const [client, buyer, seller, arbiter] = await Promise.all([demoClient(), newActor(), newActor(), newActor()]);
        setStep(1);
        const { job, hash } = await fundJob(buyer, seller, arbiter);
        add(c.logs.fund, hash);
        setStep(2);
        const lock = await client.lock({
          creator: seller.address,
          sign: seller.sign,
          strict: true,
          rule: [[{ type: "allows", contract: demo.escrowId, item: job }]],
          note: "logo.svg",
          content: { kind: "file", name: "logo.svg", mime: "image/svg+xml", data: new TextEncoder().encode(posterSvg(name.trim() || c.nameDefault)) },
        });
        add(c.logs.lock, lock.txHash);
        const policy = await client.getPolicy(lock.policyId);
        setRun({
          people: { buyer, seller, arbiter },
          job,
          policyId: lock.policyId,
          sealed: policy?.content.type === "inline" ? policy.content.sealed : PREVIEW,
        });
        track("demo_start");
      } finally {
        setStep(null);
      }
    });

  const act = (a: { by: Role; act: Act; next: Status }) =>
    guard(async () => {
      if (!run || busy) return;
      setBusy(a.act);
      try {
        const hash = await jobStep(run.people[a.by], run.job, a.act);
        add(c.logs[a.act], hash);
        setStatus(a.next);
        // Eski "hayır" artık geçerli değil; açılmış olan ise açık kalır: gören bir kopya aldı.
        setViews((v) => Object.fromEntries(ROLES.map((r) => [r, v[r] === "refused" ? "locked" : v[r]])) as Record<Role, View>);
      } finally {
        setBusy(null);
      }
    });

  const open = (role: Role) =>
    guard(async () => {
      if (!run || busy) return;
      setBusy(role);
      const who = run.people[role];
      let hash: string | undefined;
      try {
        const client = await demoClient();
        const { content } = await client.open({
          policyId: run.policyId,
          caller: who.address,
          sign: who.sign,
          submit: async (tx) => (hash = await client.submitDirect(tx)),
        });
        setViews((v) => ({ ...v, [role]: { url: svgUrl(new TextDecoder().decode(content.data)) } }));
        add(c.logs.open(c.people[role]), hash);
        track("demo_done");
      } catch (e) {
        if ((e as { code?: string }).code !== "not_allowed") throw e;
        setViews((v) => ({ ...v, [role]: "refused" }));
        add(c.logs.no(c.people[role]));
      } finally {
        setBusy(null);
      }
    });

  if (!demoReady) return <><DemoHead title={c.title} lede={c.lede} /><p className="mt-10 font-semibold">{copy[lang].off}</p></>;

  return (
    <>
      <DemoHead title={c.title} lede={c.lede} />

      {!run ? (
        <div className="mt-10 grid items-center gap-8 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:gap-16">
          {step === null ? (
            <form
              className="grid gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                void start();
              }}
            >
              <label className="grid gap-2 font-bold">
                {c.nameLabel}
                <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} className="field text-lg font-semibold" />
              </label>
              <Button type="submit" variant="primary" className="min-h-12 justify-self-start px-7">{c.start}</Button>
              <ErrorLine>{error}</ErrorLine>
            </form>
          ) : (
            <Progress steps={c.steps} at={step} />
          )}
          <Sealed bytes={PREVIEW} open={step === null} label={c.locked} className="w-full max-w-[34rem] rounded-[20px] lg:justify-self-end">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={svgUrl(posterSvg(name.trim() || c.nameDefault))} alt="" className="size-full" />
          </Sealed>
        </div>
      ) : (
        <>
          <p aria-live="polite" className="mt-10 max-w-[40ch] text-[clamp(1.375rem,2.4vw,1.875rem)] leading-snug font-extrabold">{c.status[status]}</p>
          <div className="mt-7 grid gap-5 md:grid-cols-3">
            {ROLES.map((role) => {
              const view = views[role];
              const seen = typeof view === "object";
              const acts = (ACTS[status] ?? []).filter((a) => a.by === role);
              return (
                <section key={role} aria-labelledby={`who-${role}`} className="flex flex-col">
                  <h2 id={`who-${role}`} className="mb-3 text-xl font-extrabold">{c.people[role]}</h2>
                  <Sealed bytes={run.sealed} open={seen} label={c.locked} className="rounded-[20px]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {seen && <img src={view.url} alt="logo.svg" className="size-full" />}
                  </Sealed>
                  <p aria-live="polite" className={`mt-3 min-h-6 font-semibold ${view === "refused" ? "text-danger" : seen ? "text-ok" : "text-ink-3"}`}>
                    {busy === role ? c.opening : seen ? c.opened : view === "refused" ? c.refused : c.locked}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {acts.map((a) => (
                      <Button key={a.act} variant="primary" busy={busy === a.act} disabled={!!busy} onClick={() => act(a)}>
                        {c.acts[a.act]}
                      </Button>
                    ))}
                    {!seen && (
                      <Button busy={busy === role} disabled={!!busy} onClick={() => open(role)}>
                        {c.tryOpen}
                      </Button>
                    )}
                  </div>
                </section>
              );
            })}
          </div>
          <ErrorLine>{error}</ErrorLine>
          <p className="mt-6 text-ink-3">{c.sealedHint}</p>

          <section className="mt-10 max-w-[44rem]">
            <h2 className="text-xl font-extrabold">{c.log}</h2>
            <ol className="mt-3 divide-y divide-rule">
              {log.map((e, i) => (
                <li key={i} className="flex items-baseline justify-between gap-4 py-2.5">
                  <span>{e.text}</span>
                  {e.hash && (
                    <a href={txUrl(e.hash)} target="_blank" rel="noreferrer" className="link-u shrink-0 font-mono text-sm text-ink-3 hover:text-ink">
                      {e.hash.slice(0, 8)}
                    </a>
                  )}
                </li>
              ))}
            </ol>
            <Button className="mt-6" disabled={!!busy} onClick={() => setRun(null)}>{c.again}</Button>
          </section>
        </>
      )}
      <DemoNote href={`${REPO}/blob/main/contracts/sample-escrow/src/lib.rs`} link={c.source}>{c.note}</DemoNote>
    </>
  );
}
