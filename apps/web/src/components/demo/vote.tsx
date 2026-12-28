"use client";

import { useEffect, useRef, useState } from "react";
import { errorKey } from "@/lib/browser";
import { demoClient, demoReady, ledgerTime, newActor, type Actor } from "@/lib/demo";
import { dicts, type Lang } from "@/lib/i18n";
import { track } from "@/lib/track";
import { Sealed } from "../sealed";
import { Button, ErrorLine } from "../ui";
import { copy } from "./copy";
import { DemoHead, DemoNote, Progress, REPO } from "./parts";

/*
  Oylama denemesi: oylamayı açan kişi zincirde bir kutu kurar (kural: "yalnızca ben, süre dolunca").
  Beş oy tarayıcıda bu kutuya kilitlenir. Erken sayma denemesi ve son sayım SDK'nın gerçek
  akışıdır; süreyi sözleşmenin saati belirler.
*/

const CHOICES = ["yes", "no", "abstain"] as const;
type Choice = (typeof CHOICES)[number];
const TONE: Record<Choice, string> = { yes: "bg-sun text-[#0e0e10]", no: "bg-blue text-white", abstain: "bg-cream text-[#0e0e10]" };
const VOTE_SECONDS = 45;

interface Ballot {
  who: string;
  address: string;
  item: Uint8Array;
}
interface Run {
  opener: Actor;
  policyId: string;
  endsAt: number;
  /** Defterin saati eksi bu cihazın saati: cihazın saati yanlış olsa da geri sayım doğru akar. */
  skew: number;
  ballots: Ballot[];
}

export function VoteDemo({ lang }: { lang: Lang }) {
  const c = copy[lang].vote;
  const errors = dicts[lang].errors;
  const [choice, setChoice] = useState<Choice | null>(null);
  const [step, setStep] = useState<number | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [left, setLeft] = useState(VOTE_SECONDS);
  const [over, setOver] = useState(false);
  const [counting, setCounting] = useState(false);
  const [refused, setRefused] = useState(false);
  const [votes, setVotes] = useState<Choice[] | null>(null);
  const [error, setError] = useState("");
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);

  // Geri sayım yerel saatle akar ama "bitti" kararını defterin saati verir.
  useEffect(() => {
    if (!run) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const show = setInterval(() => setLeft(Math.max(0, Math.ceil(run.endsAt - run.skew - Date.now() / 1000))), 500);
    const poll = async () => {
      const now = await ledgerTime().catch(() => 0);
      if (stop) return;
      if (now >= run.endsAt) {
        setLeft(0);
        setOver(true);
        setRefused(false);
        return;
      }
      timer = setTimeout(poll, now && run.endsAt - now > 8 ? 4000 : 1500);
    };
    void poll();
    return () => {
      stop = true;
      clearInterval(show);
      clearTimeout(timer);
    };
  }, [run]);

  const start = async (mine: Choice) => {
    setError("");
    setVotes(null);
    setOver(false);
    setRefused(false);
    setLeft(VOTE_SECONDS);
    try {
      setStep(0);
      const [client, opener, { Keypair }] = await Promise.all([demoClient(), newActor(), import("@stellar/stellar-sdk")]);
      setStep(1);
      const now = await ledgerTime();
      const skew = now - Date.now() / 1000;
      const endsAt = now + VOTE_SECONDS;
      const { policyId } = await client.createBox({
        creator: opener.address,
        sign: opener.sign,
        rule: [[{ type: "anyOf", addresses: [opener.address] }, { type: "timeAfter", at: endsAt }]],
        note: c.question,
      });
      setStep(2);
      const box = await client.getPolicy(policyId);
      if (!box) throw Object.assign(new Error("box"), { code: "try_again" });
      const others = ["Ada", "Deniz", "Mira", "Kaan"].map((who) => [who, CHOICES[Math.floor(Math.random() * 3)]!] as const);
      const ballots: Ballot[] = [];
      for (const [who, vote] of [[c.you, mine] as const, ...others]) {
        // Oy, seçmenin adresine bağlanır: başkası kopyalayıp kendi oyu diye sunarsa açılmaz.
        const address = Keypair.random().publicKey();
        const content = { kind: "text" as const, name: "", mime: "text/plain", data: new TextEncoder().encode(vote) };
        ballots.push({ who, address, item: await client.sealItem(box, content, address) });
      }
      if (!alive.current) return;
      setRun({ opener, policyId, endsAt, skew, ballots });
      track("demo_start");
    } catch (e) {
      console.error(e);
      setError(errors[errorKey(e)]);
    } finally {
      setStep(null);
    }
  };

  const count = async () => {
    if (!run || counting) return;
    setError("");
    setRefused(false);
    setCounting(true);
    try {
      const client = await demoClient();
      const box = await client.openBox({ policyId: run.policyId, caller: run.opener.address, sign: run.opener.sign });
      try {
        setVotes(
          run.ballots.map((b) => {
            const got = box.openItem({ item: b.item, context: b.address });
            if (!got.ok) throw new Error(got.error);
            return new TextDecoder().decode(got.content.data) as Choice;
          }),
        );
      } finally {
        box.close();
      }
      track("demo_done");
    } catch (e) {
      if ((e as { code?: string }).code === "not_allowed") setRefused(true);
      else {
        console.error(e);
        setError(errors[errorKey(e)]);
      }
    } finally {
      setCounting(false);
    }
  };

  const tally = (k: Choice) => votes?.filter((v) => v === k).length ?? 0;
  const head = <DemoHead title={c.title} lede={c.lede} />;
  if (!demoReady) return <>{head}<p className="mt-10 font-semibold">{copy[lang].off}</p></>;

  return (
    <>
      {head}
      <section className="mt-10 rounded-[28px] bg-paper-2 p-6 sm:p-10">
        <h2 className="max-w-[24ch] text-[clamp(1.5rem,3vw,2.25rem)] leading-tight font-extrabold text-balance">{c.question}</h2>

        {!run && step === null && (
          <form
            className="mt-7 grid justify-items-start gap-6"
            onSubmit={(e) => {
              e.preventDefault();
              if (choice) void start(choice);
            }}
          >
            <div role="radiogroup" aria-label={c.pick} className="flex flex-wrap gap-3">
              {CHOICES.map((k) => (
                <label key={k} className={`cursor-pointer rounded-2xl px-7 py-4 text-lg font-extrabold transition-[background-color,scale] duration-150 active:scale-[0.97] has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-seal-text ${choice === k ? TONE[k] : "bg-paper-3 text-ink hover:bg-rule"}`}>
                  <input type="radio" name="vote" value={k} checked={choice === k} onChange={() => setChoice(k)} className="sr-only" />
                  {c.choices[k]}
                </label>
              ))}
            </div>
            <Button type="submit" variant="primary" disabled={!choice} className="min-h-12 px-7">{c.start}</Button>
            <ErrorLine>{error}</ErrorLine>
          </form>
        )}

        {step !== null && <div className="mt-8"><Progress steps={c.steps} at={step} /></div>}

        {run && step === null && (
          <>
            <ul className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
              {run.ballots.map((b, i) => (
                <li key={b.address} className={i === 0 ? "max-sm:col-span-2" : undefined}>
                  <Sealed bytes={b.item} open={!!votes} label={c.sealed} cols={6} rows={4} className="rounded-2xl">
                    {votes && <span className={`grid size-full place-items-center text-xl font-black ${TONE[votes[i]!]}`}>{c.choices[votes[i]!]}</span>}
                  </Sealed>
                  <p className="mt-2 font-bold">{b.who}</p>
                </li>
              ))}
            </ul>

            <div className="mt-8 flex min-h-12 flex-wrap items-center gap-x-6 gap-y-4">
              {votes ? (
                <div aria-live="polite">
                  <p className="text-[clamp(1.375rem,2.6vw,2rem)] leading-tight font-extrabold">{c.result(tally("yes"), tally("no"), tally("abstain"))}</p>
                  <p className="mt-1 text-ink-2">{c.one}</p>
                </div>
              ) : (
                <>
                  <p className="min-w-[13ch] text-xl font-extrabold tabular-nums">{over ? c.ended : c.left(left)}</p>
                  <Button variant={over ? "primary" : "secondary"} busy={counting} onClick={count} className="min-h-12 px-7">
                    {counting ? c.counting : over ? c.count : c.peek}
                  </Button>
                  <p aria-live="polite" className="font-semibold text-danger">{refused && c.refused}</p>
                </>
              )}
            </div>
            <ErrorLine>{error}</ErrorLine>
            {votes && (
              <Button className="mt-6" onClick={() => { setRun(null); setVotes(null); setChoice(null); }}>{c.again}</Button>
            )}
          </>
        )}
      </section>
      <DemoNote href={`${REPO}/blob/main/examples/secret-ballot.mjs`} link={c.source}>{c.note} {copy[lang].disclaimer}</DemoNote>
    </>
  );
}
