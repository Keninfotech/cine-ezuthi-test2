/**
 * Offline phonetic transliteration: Manglish → Malayalam, Tanglish → Tamil.
 * Same language in, same language out — this only changes the script, never translates.
 *
 * Scheme is close to what people already type on WhatsApp (Mozhi-style):
 *   Malayalam: "njaan vannu" → ഞാൻ വന്നു,  "kEraLam" → കേരളം,  "undu" → ഉണ്ടു, "und" → ഉണ്ട്
 *   Tamil:     "nandri" → நன்றி, "saapadu" → சாபடு, "kaatru" → காற்று
 */
import type { Lang } from './types';

interface Table {
  vowels: Record<string, [independent: string, sign: string]>;
  consonants: Record<string, string>;
  /** consonant token → replacement when it ends a word */
  finals: Record<string, string>;
  /** consonant tokens with a different output at word start */
  initials?: Record<string, string>;
  virama: string;
  dropFinalVirama?: boolean;
  /** n/m before a stop/sibilant becomes this sign (kn/te/hi) */
  anusvara?: string;
  /** word-final "a" after a consonant is long ā (Hinglish: tha, gaya) */
  finalALong?: boolean;
  /** capitals that stay phonetic when they start a Capitalised word (e.g. Daali → ଡାଲି) */
  keepInitialCaps?: string[];
  /** consonant tokens that change form after a virama (Odia y → ୟ) */
  postVirama?: Record<string, string>;
  /** consonant tokens with a different output between two vowels (ML kadal → കടൽ, kochi → കൊച്ചി) */
  medial?: Record<string, string>;
  /** output for "c" before e/i/y (cinema → സിനിമ) */
  softC?: string;
  /** vowel tokens that become long when they end a word after a consonant (TA enge → எங்கே) */
  longFinal?: Record<string, string>;
  /** word-level override for a final consonant (ML plural -gal/-kal → ൾ) */
  finalByWord?: (word: string, tok: string) => string | undefined;
}

const NASAL_BEFORE = /^[kgcjtdpbsf]/i;

const ML: Table = {
  virama: '്',
  vowels: {
    a: ['അ', ''],
    aa: ['ആ', 'ാ'], A: ['ആ', 'ാ'],
    i: ['ഇ', 'ി'],
    ii: ['ഈ', 'ീ'], ee: ['ഈ', 'ീ'], I: ['ഈ', 'ീ'],
    u: ['ഉ', 'ു'],
    uu: ['ഊ', 'ൂ'], oo: ['ഊ', 'ൂ'], U: ['ഊ', 'ൂ'],
    e: ['എ', 'െ'],
    E: ['ഏ', 'േ'], ae: ['ഏ', 'േ'],
    ai: ['ഐ', 'ൈ'],
    o: ['ഒ', 'ൊ'],
    O: ['ഓ', 'ോ'], oa: ['ഓ', 'ോ'],
    au: ['ഔ', 'ൗ'], ou: ['ഔ', 'ൗ'],
    'R^': ['ഋ', 'ൃ'],
  },
  consonants: {
    k: 'ക', kh: 'ഖ', g: 'ഗ', gh: 'ഘ', ng: 'ങ്ങ', nk: 'ങ്ക', nch: 'ഞ്ച',
    ch: 'ച', chh: 'ഛ', c: 'ക', j: 'ജ', jh: 'ഝ', nj: 'ഞ',
    T: 'ട', Th: 'ഠ', D: 'ഡ', Dh: 'ഢ', N: 'ണ',
    t: 'ട', tt: 'ട്ട', th: 'ത', d: 'ദ', dh: 'ധ', n: 'ന',
    nt: 'ന്റ', nd: 'ണ്ട', nth: 'ന്ത', ndh: 'ന്ധ', ndr: 'ന്ദ്ര',
    p: 'പ', ph: 'ഫ', f: 'ഫ', b: 'ബ', bh: 'ഭ', m: 'മ',
    y: 'യ', r: 'ര', R: 'റ', l: 'ല', L: 'ള', v: 'വ', w: 'വ',
    sh: 'ശ', S: 'ശ', Sh: 'ഷ', s: 'സ', h: 'ഹ', zh: 'ഴ',
    x: 'ക്സ', q: 'ക്യ', z: 'സ', ksh: 'ക്ഷ', shn: 'ഷ്ണ',
  },
  finals: { n: 'ൻ', l: 'ൽ', r: 'ർ', L: 'ൾ', N: 'ൺ', m: 'ം', R: 'ർ' },
  medial: { d: 'ട', ch: 'ച്ച', nj: 'ഞ്ഞ' },
  softC: 'സ',
  finalByWord: (w, tok) => (tok === 'l' && /^[a-z]{2,}(ng|g|k)al$/i.test(w) ? 'ൾ' : undefined),
};

const TA: Table = {
  virama: '்',
  vowels: {
    a: ['அ', ''],
    aa: ['ஆ', 'ா'], A: ['ஆ', 'ா'],
    i: ['இ', 'ி'],
    ii: ['ஈ', 'ீ'], ee: ['ஈ', 'ீ'], I: ['ஈ', 'ீ'],
    u: ['உ', 'ு'],
    uu: ['ஊ', 'ூ'], oo: ['ஊ', 'ூ'], U: ['ஊ', 'ூ'],
    e: ['எ', 'ெ'],
    E: ['ஏ', 'ே'], ae: ['ஏ', 'ே'],
    ai: ['ஐ', 'ை'],
    o: ['ஒ', 'ொ'],
    O: ['ஓ', 'ோ'], oa: ['ஓ', 'ோ'],
    au: ['ஔ', 'ௌ'], ou: ['ஔ', 'ௌ'],
  },
  consonants: {
    k: 'க', g: 'க', kh: 'க', gh: 'க', c: 'க', q: 'க',
    ng: 'ங்க', nk: 'ங்க',
    ch: 'ச', s: 'ச', j: 'ஜ', nj: 'ஞ்ச', nch: 'ஞ்ச',
    t: 'ட', T: 'ட', d: 'ட', D: 'ட', tt: 'ட்ட', N: 'ண', nD: 'ண்ட',
    th: 'த', dh: 'த', n: 'ன', nn: 'ன்ன', nth: 'ந்த', nd: 'ண்ட', ndh: 'ந்த', ndr: 'ன்ற', nr: 'ன்ற',
    p: 'ப', b: 'ப', f: 'ஃப', ph: 'ஃப', bh: 'ப', m: 'ம',
    y: 'ய', r: 'ர', R: 'ற', rr: 'ற்ற', tr: 'ற்ற', l: 'ல', L: 'ள', zh: 'ழ',
    v: 'வ', w: 'வ', sh: 'ஷ', Sh: 'ஷ', S: 'ஸ', h: 'ஹ', x: 'க்ஸ', z: 'ஸ', ksh: 'க்ஷ',
  },
  finals: {},
  initials: { n: 'ந', nn: 'ந' },
  medial: { ch: 'ச்ச' },
  softC: 'ச',
  longFinal: { e: 'ே', o: 'ோ' },
};

const TE: Table = {
  virama: '్',
  anusvara: 'ం',
  vowels: {
    a: ['అ', ''],
    aa: ['ఆ', 'ా'], A: ['ఆ', 'ా'],
    i: ['ఇ', 'ి'],
    ii: ['ఈ', 'ీ'], ee: ['ఈ', 'ీ'], I: ['ఈ', 'ీ'],
    u: ['ఉ', 'ు'],
    uu: ['ఊ', 'ూ'], oo: ['ఊ', 'ూ'], U: ['ఊ', 'ూ'],
    e: ['ఎ', 'ె'],
    E: ['ఏ', 'ే'], ae: ['ఏ', 'ే'],
    ai: ['ఐ', 'ై'],
    o: ['ఒ', 'ొ'],
    O: ['ఓ', 'ో'], oa: ['ఓ', 'ో'],
    au: ['ఔ', 'ౌ'], ou: ['ఔ', 'ౌ'],
    'R^': ['ఋ', 'ృ'],
  },
  consonants: {
    k: 'క', kh: 'ఖ', g: 'గ', gh: 'ఘ', ng: 'ంగ', nk: 'ంక',
    ch: 'చ', chh: 'ఛ', c: 'క', j: 'జ', jh: 'ఝ', nj: 'ంజ',
    T: 'ట', Th: 'ఠ', D: 'డ', Dh: 'ఢ', N: 'ణ',
    t: 'త', th: 'త', thh: 'థ', tt: 'త్త', TT: 'ట్ట',
    d: 'ద', dh: 'ధ', dd: 'ద్ద', DD: 'డ్డ',
    n: 'న', nn: 'న్న',
    p: 'ప', ph: 'ఫ', f: 'ఫ', b: 'బ', bh: 'భ', m: 'మ',
    y: 'య', r: 'ర', R: 'ఱ', l: 'ల', L: 'ళ', v: 'వ', w: 'వ',
    sh: 'శ', S: 'శ', Sh: 'ష', s: 'స', h: 'హ',
    z: 'జ', q: 'క', x: 'క్స', ksh: 'క్ష', tr: 'త్ర',
  },
  finals: { m: 'ం' },
};

const KN: Table = {
  virama: '್',
  anusvara: 'ಂ',
  vowels: {
    a: ['ಅ', ''],
    aa: ['ಆ', 'ಾ'], A: ['ಆ', 'ಾ'],
    i: ['ಇ', 'ಿ'],
    ii: ['ಈ', 'ೀ'], ee: ['ಈ', 'ೀ'], I: ['ಈ', 'ೀ'],
    u: ['ಉ', 'ು'],
    uu: ['ಊ', 'ೂ'], oo: ['ಊ', 'ೂ'], U: ['ಊ', 'ೂ'],
    e: ['ಎ', 'ೆ'],
    E: ['ಏ', 'ೇ'], ae: ['ಏ', 'ೇ'],
    ai: ['ಐ', 'ೈ'],
    o: ['ಒ', 'ೊ'],
    O: ['ಓ', 'ೋ'], oa: ['ಓ', 'ೋ'],
    au: ['ಔ', 'ೌ'], ou: ['ಔ', 'ೌ'],
    'R^': ['ಋ', 'ೃ'],
  },
  consonants: {
    k: 'ಕ', kh: 'ಖ', g: 'ಗ', gh: 'ಘ', ng: 'ಂಗ', nk: 'ಂಕ',
    ch: 'ಚ', chh: 'ಛ', c: 'ಕ', j: 'ಜ', jh: 'ಝ', nj: 'ಂಜ',
    T: 'ಟ', Th: 'ಠ', D: 'ಡ', Dh: 'ಢ', N: 'ಣ',
    t: 'ತ', th: 'ತ', thh: 'ಥ', tt: 'ತ್ತ', TT: 'ಟ್ಟ',
    d: 'ದ', dh: 'ಧ', dd: 'ದ್ದ', DD: 'ಡ್ಡ',
    n: 'ನ', nn: 'ನ್ನ',
    p: 'ಪ', ph: 'ಫ', f: 'ಫ', b: 'ಬ', bh: 'ಭ', m: 'ಮ',
    y: 'ಯ', r: 'ರ', R: 'ಱ', l: 'ಲ', L: 'ಳ', v: 'ವ', w: 'ವ',
    sh: 'ಶ', S: 'ಶ', Sh: 'ಷ', s: 'ಸ', h: 'ಹ',
    z: 'ಜ', q: 'ಕ', x: 'ಕ್ಸ', ksh: 'ಕ್ಷ', tr: 'ತ್ರ',
  },
  finals: {},
};

const HI: Table = {
  virama: '्',
  anusvara: 'ं',
  finalALong: true,
  keepInitialCaps: ['T', 'D'],
  vowels: {
    a: ['अ', ''],
    aa: ['आ', 'ा'], A: ['आ', 'ा'],
    i: ['इ', 'ि'],
    ii: ['ई', 'ी'], ee: ['ई', 'ी'], I: ['ई', 'ी'],
    u: ['उ', 'ु'],
    uu: ['ऊ', 'ू'], oo: ['ऊ', 'ू'], U: ['ऊ', 'ू'],
    e: ['ए', 'े'],
    E: ['ए', 'े'], ae: ['ए', 'े'],
    ai: ['ऐ', 'ै'],
    o: ['ओ', 'ो'],
    O: ['ओ', 'ो'], oa: ['ओ', 'ो'],
    au: ['औ', 'ौ'], ou: ['औ', 'ौ'],
    'R^': ['ऋ', 'ृ'],
  },
  consonants: {
    k: 'क', kh: 'ख', g: 'ग', gh: 'घ', ng: 'ंग', nk: 'ंक',
    ch: 'च', chh: 'छ', c: 'क', j: 'ज', jh: 'झ', nj: 'ंज',
    cch: 'च्छ', chch: 'च्छ',
    T: 'ट', Th: 'ठ', D: 'ड', Dh: 'ढ', N: 'ण',
    t: 'त', tt: 'त्त', TT: 'ट्ट', th: 'थ', d: 'द', dh: 'ध',
    dd: 'द्द', DD: 'ड्ड', n: 'न', nn: 'न्न',
    p: 'प', ph: 'फ', f: 'फ़', b: 'ब', bh: 'भ', m: 'म',
    y: 'य', r: 'र', l: 'ल', v: 'व', w: 'व',
    sh: 'श', S: 'श', Sh: 'ष', s: 'स', h: 'ह',
    z: 'ज़', q: 'क़', x: 'क्स', ksh: 'क्ष', gy: 'ज्ञ', tr: 'त्र',
  },
  finals: {},
  dropFinalVirama: true,
};

const OR: Table = {
  virama: '୍',
  keepInitialCaps: ['T', 'D'],
  postVirama: { y: 'ୟ' },
  vowels: {
    a: ['ଅ', ''],
    aa: ['ଆ', 'ା'], A: ['ଆ', 'ା'],
    i: ['ଇ', 'ି'],
    ii: ['ଈ', 'ୀ'], ee: ['ଈ', 'ୀ'], I: ['ଈ', 'ୀ'],
    u: ['ଉ', 'ୁ'],
    uu: ['ଊ', 'ୂ'], oo: ['ଊ', 'ୂ'], U: ['ଊ', 'ୂ'],
    e: ['ଏ', 'େ'],
    E: ['ଏ', 'େ'], ae: ['ଏ', 'େ'],
    ai: ['ଐ', 'ୈ'],
    o: ['ଓ', 'ୋ'],
    O: ['ଓ', 'ୋ'], oa: ['ଓ', 'ୋ'],
    au: ['ଔ', 'ୌ'], ou: ['ଔ', 'ୌ'],
    'R^': ['ଋ', 'ୃ'],
  },
  consonants: {
    k: 'କ', kh: 'ଖ', g: 'ଗ', gh: 'ଘ', ng: 'ଙ୍ଗ', nk: 'ଙ୍କ',
    ch: 'ଚ', chh: 'ଛ', c: 'କ', j: 'ଜ', jh: 'ଝ', nj: 'ଞ',
    cch: 'ଚ୍ଛ', chch: 'ଚ୍ଛ',
    T: 'ଟ', Th: 'ଠ', D: 'ଡ', Dh: 'ଢ', N: 'ଣ',
    t: 'ତ', tt: 'ତ୍ତ', TT: 'ଟ୍ଟ', th: 'ଥ', d: 'ଦ', dh: 'ଧ',
    dd: 'ଦ୍ଦ', DD: 'ଡ୍ଡ', n: 'ନ', nn: 'ନ୍ନ',
    p: 'ପ', ph: 'ଫ', f: 'ଫ', b: 'ବ', bh: 'ଭ', m: 'ମ',
    y: 'ଯ', Y: 'ୟ', r: 'ର', l: 'ଲ', L: 'ଳ', v: 'ବ', w: 'ବ',
    sh: 'ଶ', S: 'ଶ', Sh: 'ଷ', s: 'ସ', h: 'ହ',
    z: 'ଜ', q: 'କ', x: 'କ୍ସ', ksh: 'କ୍ଷ', tr: 'ତ୍ର',
  },
  finals: {},
  dropFinalVirama: true,
};

export const COMMON_WORDS: Partial<Record<Lang, Record<string, string>>> = {
  kn: {
    kannada: 'ಕನ್ನಡ',
    karnatak: 'ಕರ್ನಾಟಕ',
    karnataka: 'ಕರ್ನಾಟಕ',
    bengaluru: 'ಬೆಂಗಳೂರು',
    bangalore: 'ಬೆಂಗಳೂರು',
    namaskara: 'ನಮಸ್ಕಾರ',
    namaskaram: 'ನಮಸ್ಕಾರ',
    hegiddira: 'ಹೇಗಿದ್ದೀರಾ',
    hegiddeera: 'ಹೇಗಿದ್ದೀರಾ',
    hegiddiya: 'ಹೇಗಿದ್ದೀಯ',
    chennagi: 'ಚೆನ್ನಾಗಿ',
    channagi: 'ಚೆನ್ನಾಗಿ',
    oota: 'ಊಟ',
    beku: 'ಬೇಕು',
    beda: 'ಬೇಡ',
    bidi: 'ಬಿಡಿ',
    nodu: 'ನೋಡು',
    nodi: 'ನೋಡಿ',
    madu: 'ಮಾಡು',
    madi: 'ಮಾಡಿ',
    maadi: 'ಮಾಡಿ',
    kodu: 'ಕೊಡು',
    kodi: 'ಕೊಡಿ',
    banni: 'ಬನ್ನಿ',
    hogi: 'ಹೋಗಿ',
    mattu: 'ಮತ್ತು',
    gottu: 'ಗೊತ್ತು',
    ivattu: 'ಇವತ್ತು',
    naale: 'ನಾಳೆ',
    yaru: 'ಯಾರು',
    yaaru: 'ಯಾರು',
    yenu: 'ಏನು',
    yaake: 'ಯಾಕೆ',
    ondu: 'ಒಂದು',
    ondhu: 'ಒಂದು',
    eradu: 'ಎರಡು',
    mooru: 'ಮೂರು',
    naalku: 'ನಾಲ್ಕು',
    aidu: 'ಐದು',
    aaru: 'ಆರು',
    aar: 'ಆರು',
    elu: 'ಏಳು',
    entu: 'ಎಂಟು',
    ombattu: 'ಒಂಬತ್ತು',
    hattu: 'ಹತ್ತು',
    mane: 'ಮನೆ',
    dina: 'ದಿನ',
    raatri: 'ರಾತ್ರಿ',
    tumba: 'ತುಂಬಾ',
    tindi: 'ತಿಂಡಿ',
    tande: 'ತಂದೆ',
    tangi: 'ತಂಗಿ',
    anna: 'ಅಣ್ಣ',
    akka: 'ಅಕ್ಕ',
    guru: 'ಗುರು',
    dhanyavada: 'ಧನ್ಯವಾದ',
    dhanyavadagalu: 'ಧನ್ಯವಾದಗಳು',
    krishna: 'ಕೃಷ್ಣ',
    ramu: 'ರಾಮು',
  },
  hi: {
    kya: 'क्या',
    kyaa: 'क्या',
    mein: 'में',
    krishna: 'कृष्ण',
    taka: 'टाका',
    taaka: 'टाका',
    hindi: 'हिन्दी',
    hindustani: 'हिन्दुस्तानी',
    hindustan: 'हिन्दुस्तान',
    bharat: 'भारत',
    main: 'मैं',
    hain: 'हैं',
    nahi: 'नहीं',
    nahin: 'नहीं',
    achha: 'अच्छा',
    acha: 'अच्छा',
    accha: 'अच्छा',
    achcha: 'अच्छा',
    kuch: 'कुछ',
    kuchh: 'कुछ',
    kyun: 'क्यों',
    kyon: 'क्यों',
    kaise: 'कैसे',
    kaisa: 'कैसा',
    kaisi: 'कैसी',
    bahut: 'बहुत',
    bhai: 'भाई',
    behan: 'बहन',
    maa: 'माँ',
    dhanyawad: 'धन्यवाद',
    dhanyavad: 'धन्यवाद',
    namaste: 'नमस्ते',
    namaskar: 'नमस्कार',
    shukriya: 'शुक्रिया',
    kripya: 'कृपया',
    kripaya: 'कृपया',
    zindagi: 'ज़िंदगी',
    dost: 'दोस्त',
    pyaar: 'प्यार',
    pyar: 'प्यार',
    hoga: 'होगा',
    hogi: 'होगी',
    honge: 'होंगे',
    raha: 'रहा',
    rahi: 'रही',
    rahe: 'रहे',
    karta: 'करता',
    karti: 'करती',
    karte: 'करते',
    lekin: 'लेकिन',
    magar: 'मगर',
    hamesha: 'हमेशा',
    samajh: 'समझ',
    ghar: 'घर',
    duniya: 'दुनिया',
    khushi: 'ख़ुशी',
    baat: 'बात',
    shanti: 'शान्ति',
    chahiye: 'चाहिए',
    theek: 'ठीक',
    thik: 'ठीक',
    aap: 'आप',
    hum: 'हम',
    ham: 'हम',
    tum: 'तुम',
    yeh: 'यह',
    woh: 'वह',
    voh: 'वह',
    dinesh: 'दिनेश',
    tarun: 'तरुण',
    deepak: 'दीपक',
    tanvi: 'तन्वी',
    divya: 'दिव्या',
    dharma: 'धर्म',
    dharm: 'धर्म',
    thakur: 'ठाकुर',
  },
  te: {
    telugu: 'తెలుగు',
    andhra: 'ఆంధ్ర',
    namaskaram: 'నమస్కారం',
    namaskaraalu: 'నమస్కారాలు',
    dhanyavadalu: 'ధన్యవాదాలు',
    danyavadalu: 'ధన్యవాదాలు',
    bagunnara: 'బాగున్నారా',
    bavunnara: 'బాగున్నారా',
    chala: 'చాలా',
    enti: 'ఏంటి',
    eppudu: 'ఎప్పుడు',
    ekkada: 'ఎక్కడ',
    enduku: 'ఎందుకు',
    chustunna: 'చూస్తున్నా',
    cheppu: 'చెప్పు',
    avunu: 'అవును',
    kaadu: 'కాదు',
    kadu: 'కాదు',
    tammudu: 'తమ్ముడు',
    thammudu: 'తమ్ముడు',
    taruvatha: 'తరువాత',
    illu: 'ఇల్లు',
    pagalu: 'పగలు',
    ratri: 'రాత్రి',
    sneham: 'స్నేహం',
    amma: 'అమ్మ',
    nanna: 'నాన్న',
    anna: 'అన్న',
    akka: 'అక్క',
    krishna: 'కృష్ణ',
    ramu: 'రాము',
  },
  ta: {
    vendaam: 'வேண்டாம்',
    venaam: 'வேணாம்',
    venum: 'வேணும்',
    aachu: 'ஆச்சு',
    enge: 'எங்கே',
    inge: 'இங்கே',
    ange: 'அங்கே',
    po: 'போ',
    vaa: 'வா',
    podaa: 'போடா',
    poda: 'போடா',
    vaada: 'வாடா',
    enna: 'என்ன',
    yen: 'ஏன்',
    epdi: 'எப்படி',
    enakku: 'எனக்கு',
    unakku: 'உனக்கு',
    naan: 'நான்',
    nee: 'நீ',
    neenga: 'நீங்க',
    avan: 'அவன்',
    aval: 'அவள்',
    avanga: 'அவங்க',
    naanga: 'நாங்க',
    naama: 'நாம',
    amaam: 'ஆமாம்',
    sari: 'சரி',
    ippo: 'இப்போ',
    appo: 'அப்போ',
    inniki: 'இன்னிக்கு',
    innikku: 'இன்னிக்கு',
    naalaikku: 'நாளைக்கு',
    nethu: 'நேத்து',
    raathiri: 'ராத்திரி',
    pesu: 'பேசு',
    pechu: 'பேச்சு',
    paaru: 'பாரு',
    sollu: 'சொல்லு',
    theriyum: 'தெரியும்',
    theriyaadhu: 'தெரியாது',
    puriyudhu: 'புரியுது',
    machan: 'மச்சான்',
    machi: 'மச்சி',
    thalaivaa: 'தலைவா',
    kanna: 'கண்ணா',
    sir: 'சார்',
    saar: 'சார்',
    cinema: 'சினிமா',
    scene: 'சீன்',
    car: 'கார்',
    bus: 'பஸ்',
    phone: 'போன்',
    mobile: 'மொபைல்',
    camera: 'கேமரா',
    police: 'போலீஸ்',
    doctor: 'டாக்டர்',
    hospital: 'ஹாஸ்பிட்டல்',
    school: 'ஸ்கூல்',
    college: 'காலேஜ்',
    office: 'ஆபீஸ்',
    room: 'ரூம்',
    road: 'ரோடு',
    hotel: 'ஹோட்டல்',
    tea: 'டீ',
    coffee: 'காபி',
    ok: 'ஓகே',
    okay: 'ஓகே',
    sorry: 'சாரி',
    thanks: 'தேங்க்ஸ்',
    please: 'ப்ளீஸ்',
    hello: 'ஹலோ',
    hi: 'ஹாய்',
    bye: 'பை',
    time: 'டைம்',
    love: 'லவ்',
    friend: 'ஃப்ரெண்ட்',
    dheena: 'தீனா',
    srividhya: 'ஸ்ரீவித்யா',
    sri: 'ஸ்ரீ',
    sridevi: 'ஸ்ரீதேவி',
    tamil: 'தமிழ்',
    tamizh: 'தமிழ்',
    vanakkam: 'வணக்கம்',
    nandri: 'நன்றி',
    seri: 'சரி',
    illai: 'இல்லை',
    illa: 'இல்லை',
    aama: 'ஆமா',
    eppadi: 'எப்படி',
    irukkeenga: 'இருக்கீங்க',
    irukkinga: 'இருக்கீங்க',
    nalla: 'நல்ல',
    padam: 'படம்',
    kaatru: 'காற்று',
    amma: 'அம்மா',
    appa: 'அப்பா',
    thambi: 'தம்பி',
    thangachi: 'தங்கச்சி',
    anna: 'அண்ணா',
    akka: 'அக்கா',
    veedu: 'வீடு',
    kaalai: 'காலை',
    maalai: 'மாலை',
    iravu: 'இரவு',
    kadhal: 'காதல்',
    ramu: 'ராமு',
  },
  or: {
    odia: 'ଓଡ଼ିଆ',
    oriya: 'ଓଡ଼ିଆ',
    odisha: 'ଓଡ଼ିଶା',
    orissa: 'ଓଡ଼ିଶା',
    namaskar: 'ନମସ୍କାର',
    namaskara: 'ନମସ୍କାର',
    dhanyabad: 'ଧନ୍ୟବାଦ',
    dhanyawad: 'ଧନ୍ୟବାଦ',
    kemiti: 'କେମିତି',
    bhala: 'ଭଲ',
    ghara: 'ଘର',
    ghar: 'ଘର',
    bapa: 'ବାପା',
    baapa: 'ବାପା',
    maa: 'ମାଆ',
    pani: 'ପାଣି',
    khai: 'ଖାଇବା',
    khaiba: 'ଖାଇବା',
    aasa: 'ଆସ',
    jiba: 'ଯିବା',
    dina: 'ଦିନ',
    rati: 'ରାତି',
    sakala: 'ସକାଳ',
    sandhya: 'ସନ୍ଧ୍ୟା',
    dinesh: 'ଦିନେଶ',
    tarun: 'ତରୁଣ',
    deepak: 'ଦୀପକ',
    tanvi: 'ତନ୍ୱୀ',
    divya: 'ଦିବ୍ୟା',
    ramu: 'ରାମୁ',
  },
  ml: {
    odi: 'ഓടി',
    sundari: 'സുന്ദരി',
    sundaram: 'സുന്ദരം',
    pokunnu: 'പോകുന്നു',
    chechi: 'ചേച്ചി',
    chetta: 'ചേട്ടാ',
    chettan: 'ചേട്ടൻ',
    paranju: 'പറഞ്ഞു',
    parayu: 'പറയൂ',
    krishnan: 'കൃഷ്ണൻ',
    krishna: 'കൃഷ്ണ',
    thengu: 'തെങ്ങ്',
    anchu: 'അഞ്ച്',
    enikku: 'എനിക്ക്',
    ninakku: 'നിനക്ക്',
    alle: 'അല്ലേ',
    aano: 'ആണോ',
    aanu: 'ആണ്',
    illa: 'ഇല്ല',
    venda: 'വേണ്ട',
    venam: 'വേണം',
    pokam: 'പോകാം',
    poda: 'പോടാ',
    podi: 'പോടീ',
    vaa: 'വാ',
    vaada: 'വാടാ',
    mole: 'മോളേ',
    mone: 'മോനേ',
    achan: 'അച്ഛൻ',
    acchan: 'അച്ഛൻ',
    ammachi: 'അമ്മച്ചി',
    ente: 'എന്റെ',
    avalude: 'അവളുടെ',
    avante: 'അവന്റെ',
    ningal: 'നിങ്ങൾ',
    njangal: 'ഞങ്ങൾ',
    nammal: 'നമ്മൾ',
    avar: 'അവർ',
    avaru: 'അവര്',
    sheri: 'ശരി',
    shari: 'ശരി',
    kollam: 'കൊള്ളാം',
    pinne: 'പിന്നെ',
    ippo: 'ഇപ്പോ',
    ippol: 'ഇപ്പോൾ',
    appol: 'അപ്പോൾ',
    nale: 'നാളെ',
    innu: 'ഇന്ന്',
    innale: 'ഇന്നലെ',
    raathri: 'രാത്രി',
    rathri: 'രാത്രി',
    pakal: 'പകൽ',
    veettil: 'വീട്ടിൽ',
    sir: 'സാർ',
    saar: 'സാർ',
    cinema: 'സിനിമ',
    scene: 'സീൻ',
    car: 'കാർ',
    bus: 'ബസ്',
    phone: 'ഫോൺ',
    mobile: 'മൊബൈൽ',
    camera: 'ക്യാമറ',
    police: 'പോലീസ്',
    doctor: 'ഡോക്ടർ',
    hospital: 'ഹോസ്പിറ്റൽ',
    school: 'സ്കൂൾ',
    college: 'കോളേജ്',
    office: 'ഓഫീസ്',
    room: 'റൂം',
    road: 'റോഡ്',
    station: 'സ്റ്റേഷൻ',
    hotel: 'ഹോട്ടൽ',
    tea: 'ടീ',
    coffee: 'കോഫി',
    ok: 'ഓക്കേ',
    okay: 'ഓക്കേ',
    sorry: 'സോറി',
    thanks: 'താങ്ക്സ്',
    please: 'പ്ലീസ്',
    hello: 'ഹലോ',
    hi: 'ഹായ്',
    bye: 'ബൈ',
    time: 'ടൈം',
    love: 'ലവ്',
    friend: 'ഫ്രണ്ട്',
    malayalam: 'മലയാളം',
    keralam: 'കേരളം',
    namaskaram: 'നമസ്കാരം',
    nanni: 'നന്ദി',
    sugham: 'സുഖം',
    sukham: 'സുഖം',
    evide: 'എവിടെ',
    entha: 'എന്താ',
    enth: 'എന്ത്',
    aaru: 'ആര്',
    chayakada: 'ചായക്കട',
    veedu: 'വീട്',
    mazhakkaalam: 'മഴക്കാലം',
    njaan: 'ഞാൻ',
    njan: 'ഞാൻ',
    vannu: 'വന്നു',
    poyi: 'പോയി',
    ramu: 'രാമു',
  },
};

const TABLES: Partial<Record<Lang, Table>> = { ml: ML, ta: TA, te: TE, kn: KN, hi: HI, or: OR };

let USER_WORDS: Partial<Record<Lang, Map<string, string> | Record<string, string>>> = {};

/** Set or remove the in-memory personal dictionary for a language. */
export function setUserDictionary(
  lang: Lang,
  dict: Map<string, string> | Record<string, string> | null | undefined
): void {
  if (!dict) {
    delete USER_WORDS[lang];
  } else {
    USER_WORDS[lang] = dict;
  }
}

/** Check if a latin word exists in the personal dictionary or COMMON_WORDS. */
export function isDictionaryWord(word: string, lang: Lang): boolean {
  const lower = word.toLowerCase();
  const udict = USER_WORDS[lang];
  if (udict) {
    if (udict instanceof Map) {
      if (udict.has(lower)) return true;
    } else if (Object.prototype.hasOwnProperty.call(udict, lower)) {
      return true;
    }
  }
  const dict = COMMON_WORDS[lang];
  if (dict && Object.prototype.hasOwnProperty.call(dict, lower)) return true;
  return false;
}

function tokens(t: Table) {
  const all = [...Object.keys(t.vowels), ...Object.keys(t.consonants)];
  const max = Math.max(...all.map((k) => k.length));
  return { max };
}

/** Transliterate a single latin word. Non-letters pass through unchanged. */
export function transliterateWord(word: string, lang: Lang): string {
  const t = TABLES[lang];
  if (!t || !/[a-zA-Z]/.test(word)) return word;

  const lower = word.toLowerCase();

  // personal dictionary: own properties / Map.has only (checked first)
  const udict = USER_WORDS[lang];
  if (udict) {
    if (udict instanceof Map) {
      if (udict.has(lower)) return udict.get(lower)!;
    } else if (Object.prototype.hasOwnProperty.call(udict, lower)) {
      return udict[lower];
    }
  }

  // dictionary: own properties only
  const dict = COMMON_WORDS[lang];
  if (dict && Object.prototype.hasOwnProperty.call(dict, lower)) return dict[lower];

  // Sentence-case ("Amma", "Ramu") is ordinary capitalisation, not a phonetic capital.
  if (/^[A-Z][a-z]+$/.test(word) && !(t.keepInitialCaps?.includes(word[0]) && word[1] !== 'h')) {
    word = word[0].toLowerCase() + word.slice(1);
  }
  const { max } = tokens(t);
  let out = '';
  let i = 0;
  let prevCons: string | null = null; // latin token of pending consonant
  let atWordStart = true;
  let prevWasVowel = false;
  const fullWord = word;

  const flushFinal = () => {
    if (prevCons === null) return;
    const fin = t.finalByWord?.(fullWord, prevCons) ?? t.finals[prevCons];
    if (fin) {
      // replace the consonant just emitted by its final (chillu / anusvara) form
      const emitted = consonantOut(prevCons, false);
      out = out.slice(0, out.length - emitted.length) + fin;
    } else if (!t.dropFinalVirama) {
      out += t.virama;
    }
    prevCons = null;
  };

  const consonantOut = (tok: string, initial: boolean) =>
    (initial && t.initials?.[tok]) || t.consonants[tok];

  while (i < word.length) {
    const ch = word[i];
    if (!/[a-zA-Z^]/.test(ch)) {
      flushFinal();
      out += ch;
      i++;
      atWordStart = true;
      prevWasVowel = false;
      continue;
    }
    // explicit anusvara (capital M), e.g. saMskruta
    if (ch === 'M' && t.anusvara) {
      out += t.anusvara;
      prevCons = null;
      atWordStart = false;
      i++;
      continue;
    }
    let matched = false;
    for (let len = Math.min(max, word.length - i); len > 0; len--) {
      const raw = word.substr(i, len);
      // exact (case-sensitive) token first; fall back to lower-case for unknown capitals
      const cands = t.vowels[raw] || t.consonants[raw] ? [raw] : [raw.toLowerCase()];
      for (const tok of cands) {
        if (t.vowels[tok]) {
          const [ind, sign] = t.vowels[tok];
          const atEnd = i + len === word.length;
          const longA = tok === 'a' && t.finalALong && prevCons !== null && atEnd;
          const longEnd = prevCons !== null && atEnd ? t.longFinal?.[tok] : undefined;
          out += prevCons !== null ? (longA ? t.vowels.aa[1] : longEnd ?? sign) : ind;
          prevCons = null;
          prevWasVowel = true;
          matched = true;
        } else if (t.consonants[tok]) {
          if (
            t.anusvara && prevCons === null && !atWordStart &&
            (tok === 'n' || tok === 'm') && NASAL_BEFORE.test(word.slice(i + len))
          ) {
            out += t.anusvara; // mundina → ಮುಂದಿನ
            prevWasVowel = false;
          } else {
            if (prevCons !== null) out += t.virama;
            const nextCh = word[i + len] ?? '';
            const nextVowel = /[aeiouAEIOU]/.test(nextCh);
            let o = (prevCons !== null && t.postVirama?.[tok]) || consonantOut(tok, atWordStart);
            if (tok === 'c' && t.softC && /[eiy]/i.test(nextCh)) o = t.softC;
            else if (prevWasVowel && nextVowel && t.medial?.[tok]) o = t.medial[tok];
            out += o;
            prevCons = tok;
            prevWasVowel = false;
          }
          matched = true;
        }
        if (matched) {
          i += len;
          atWordStart = false;
          break;
        }
      }
      if (matched) break;
    }
    if (!matched) {
      flushFinal();
      out += ch;
      i++;
    }
  }
  flushFinal();
  return out;
}

/** Transliterate a whole string, word by word, leaving existing Indic text untouched. */
export function transliterate(text: string, lang: Lang): string {
  return text.replace(/[A-Za-z^]+/g, (w) => transliterateWord(w, lang));
}

export const canTransliterate = (lang: Lang) => !!TABLES[lang];
