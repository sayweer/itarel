import s from "./vault-architecture.module.css";

// Pen strokes are kept separate so the illustration can be inked in reading order.
function Orbit() {
  return (
    <svg aria-hidden data-sketch viewBox="0 0 300 155" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M104 93C85 40 151 1 188 43Q199 55 199 68M104 92C126 152 195 130 200 80M111 57Q106 66 109 81"/>
      <path d="M130 80Q126 51 161 57M171 74Q175 103 140 98M122 87L178 58M123 99L178 70"/>
      <path className={s.ink} d="M103 81C-90 191 354 49 240 35Q224 34 197 43M30 129Q55 123 89 109"/>
      <path d="M105 112q4 10 14 14m-7-15 14 15m-7-13 10 11m-4-9 5 5M183 33l6 8m0-6 8 11M49 53h20m-10-11-1 20m166 40 17-4m-10-8 4 19m-20-88 7-10m-3 16 12-5M88 35l-8-12m6 19-13-5"/>
      <path className={s.ink} d="M248 39l8-19 24-5-4 19-22 6-7 11m12-17 10-10M84 139l7 3 5-7"/>
    </svg>
  );
}

function LockSketch() {
  return (
    <svg aria-hidden data-sketch viewBox="0 0 300 155" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <path d="M83 64L177 51 188 126 92 141 81 65 69 57 162 45 177 51M69 58 79 130 91 140M75 73l8 6m-6 1 8 8m-7 3 7 6m-6 3 8 7m-7 2 8 7m-7 3 8 7"/>
      <path d="M92 54C76 4 142-10 146 34l-11 3C131 10 94 19 104 53M173 77l6 44-40 7M130 99C106 71 157 66 140 97l5 14-18 3Z"/>
      <path className={s.ink} d="M118 106C88 56 161 47 164 95S109 138 107 98M192 36Q233 35 221 78l-8-16m8 16 17-15"/>
      <path d="M191 29l14-13m-49 14 10-15m-2 24 13-3M43 83l-17 2m20 6-16 9m18 3-9 10M240 120l25-7m-9-10-4 24"/>
    </svg>
  );
}

export function FieldBook({ tr }: { tr: boolean }) {
  return (
    <div className={s.book} data-book>
      <div className={s.paper}>
        <section>
          <small>ITAREL &nbsp; / &nbsp; 01</small>
          <h3 data-write>{tr ? "Beta notları" : "Beta notes"}</h3>
          <Orbit />
          <p data-write>{tr ? "Stellar testnet’te denemeler ücretsiz. Gerçek fon harcamazsın." : "We’re on Stellar testnet. You can try it for free without spending real funds."}</p>
          <p data-write>{tr ? "Beta boyunca üç düğümü de Itarel işletiyor. Mainnet için bağımsız operatörler planlıyoruz." : "Itarel runs all three nodes during beta. We plan to use independent operators on mainnet."}</p>
        </section>
        <section>
          <small>ITAREL &nbsp; / &nbsp; 02</small>
          <h3 data-write>{tr ? "Paylaşmadan önce" : "Before you share"}</h3>
          <LockSketch />
          <p data-write>{tr ? "Bağımsız güvenlik denetimi henüz tamamlanmadı. Topluluğunu zora sokacak bir şeyi buraya koyma." : "The independent security audit is still pending. Keep anything that could hurt your community out of the beta."}</p>
          <p data-write>{tr ? "Unutma, linki açabilen biri gördüklerini kopyalayabilir." : "Remember, anyone who opens a link can copy what they see."}</p>
        </section>
      </div>
    </div>
  );
}
