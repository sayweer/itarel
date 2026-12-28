import type { Lang } from "@/lib/i18n";

const en = {
  title: ["Your contract", "decides who opens it."],
  lede: "itarel locks files, votes and messages on Stellar. Your own contract says who can open each one, and when. Your server never holds the key.",
  live: "Try it on testnet",
  guide: "Read the guide",
  stage: "A designer delivers a logo. One file, three screens.",
  says: "In the escrow contract, the job is",
  states: { funded: "Funded", paid: "Paid", disputed: "In dispute" },
  people: { buyer: "Buyer", seller: "Designer", arbiter: "Arbiter" },
  locked: "Locked",
  why: {
    funded: { buyer: "Sees it was delivered. Has to pay first.", seller: "Can't take it back anymore.", arbiter: "No dispute, no access." },
    paid: { buyer: "Paid, so it opens.", seller: "Has the money. Can be offline.", arbiter: "Still no access." },
    disputed: { buyer: "Waits for the decision.", seller: "Can't swap the file.", arbiter: "Sees the real file and decides." },
  },
  sampleName: "North Coffee",
  vote: {
    title: "Nobody counts early.",
    body: "Each vote is sealed in the voter's browser. Until voting ends nobody can read it, not even the person who opened the vote. Then one request opens them all.",
    end: "End the vote",
    back: "Back to voting",
    choices: { yes: "Yes", no: "No" },
    sealed: "Sealed vote",
    tally: (yes: number, no: number) => `${yes} yes, ${no} no`,
    running: "Voting is open",
    try: "Cast a real sealed vote",
  },
  code: {
    title: "One function in your contract.",
    body: "itarel asks can_open every time someone wants in. If the answer is no, or the call fails, the file stays locked.",
    contract: "Your contract",
    app: "Your app",
  },
  fits: {
    title: "Where it fits today",
    rows: [
      ["Escrow and freelance work", "Final files open when the money moves. Trustless Work escrows need no change: we wrote the small contract that reads them."],
      ["Votes and sealed bids", "We ran a full vote on a copy of Tansu's contract on testnet. It needed no change either."],
      ["Your own contract", "Add can_open and return true or false. Any rule you can write in a contract works."],
      ["No contract at all", "Token balance, a list of wallets, or a date. These rules are built in."],
    ],
  },
  limits: {
    title: "What isn't done yet",
    rows: [
      "We run all three key servers ourselves. Any two of them can open what you lock, so today you have to trust us. Independent teams need to take them over before mainnet.",
      "Nobody has audited the cryptography or the contracts.",
      "It only runs on Stellar testnet.",
      "Whoever opens something can keep a copy. Whoever counts the votes sees each one after voting ends.",
    ],
  },
  communities: { title: "Just want to send your token holders a link?", cta: "See token communities" },
  notes: "itarel is independent. It isn't affiliated with Tansu, Trustless Work or the Stellar Development Foundation.",
};

const tr: typeof en = {
  title: ["Kimin açacağına", "kontratın karar verir."],
  lede: "itarel dosyaları, oyları ve mesajları Stellar'da kilitler. Her birini kimin, ne zaman açacağını senin kontratın söyler. Anahtar hiçbir zaman senin sunucunda durmaz.",
  live: "Test ağında dene",
  guide: "Rehberi oku",
  stage: "Tasarımcı bir logo teslim ediyor. Tek dosya, üç ekran.",
  says: "Emanet kontratında işin durumu",
  states: { funded: "Para emanette", paid: "Ödendi", disputed: "Anlaşmazlık" },
  people: { buyer: "Alıcı", seller: "Tasarımcı", arbiter: "Hakem" },
  locked: "Kilitli",
  why: {
    funded: { buyer: "Teslim edildiğini görüyor. Önce ödemeli.", seller: "Artık geri çekemez.", arbiter: "Anlaşmazlık yok, erişim de yok." },
    paid: { buyer: "Ödedi, açıldı.", seller: "Parasını aldı. Çevrimdışı olabilir.", arbiter: "Hâlâ erişimi yok." },
    disputed: { buyer: "Kararı bekliyor.", seller: "Dosyayı değiştiremez.", arbiter: "Gerçek dosyayı görüp karar veriyor." },
  },
  sampleName: "Kuzey Kahve",
  vote: {
    title: "Kimse erken sayamaz.",
    body: "Her oy, seçmenin tarayıcısında kilitlenir. Oylama bitene kadar kimse okuyamaz, oylamayı açan kişi bile. Bitince tek istek hepsini açar.",
    end: "Oylamayı bitir",
    back: "Oylamaya dön",
    choices: { yes: "Evet", no: "Hayır" },
    sealed: "Kilitli oy",
    tally: (yes, no) => `${yes} evet, ${no} hayır`,
    running: "Oylama sürüyor",
    try: "Gerçek bir kilitli oy ver",
  },
  code: {
    title: "Kontratına tek bir fonksiyon.",
    body: "Biri açmak istediğinde itarel her seferinde can_open'a sorar. Cevap hayırsa ya da çağrı hata verirse dosya kilitli kalır.",
    contract: "Senin kontratın",
    app: "Senin uygulaman",
  },
  fits: {
    title: "Bugün nerede işe yarıyor",
    rows: [
      ["Emanet ve serbest çalışma", "Son dosyalar para el değiştirince açılır. Trustless Work emanetlerinde değişiklik gerekmez: onları okuyan küçük kontratı biz yazdık."],
      ["Oylama ve kapalı teklif", "Tansu'nun kontratının test ağındaki bir kopyasında baştan sona bir oylama yaptık. Onda da değişiklik gerekmedi."],
      ["Kendi kontratın", "can_open ekle, true ya da false döndür. Kontratta yazabildiğin her kural olur."],
      ["Kontratsız", "Token bakiyesi, cüzdan listesi ya da tarih. Bu kurallar hazır geliyor."],
    ],
  },
  limits: {
    title: "Henüz bitmeyenler",
    rows: [
      "Üç anahtar sunucusunu da biz çalıştırıyoruz. İkisi bir araya gelince kilitlediğini açabilir, yani bugün bize güvenmen gerekiyor. Ana ağdan önce bunları bağımsız ekipler devralmalı.",
      "Şifrelemeyi de kontratları da kimse denetlemedi.",
      "Yalnızca Stellar test ağında çalışıyor.",
      "Açan kişi bir kopyasını saklayabilir. Oyları sayan kişi, oylama bitince her oyu tek tek görür.",
    ],
  },
  communities: { title: "Yalnızca token sahiplerine link mi göndermek istiyorsun?", cta: "Token topluluklarına bak" },
  notes: "itarel bağımsızdır. Tansu, Trustless Work ve Stellar Development Foundation ile bağlantısı yoktur.",
};

export const copy: Record<Lang, typeof en> = { en, tr };
