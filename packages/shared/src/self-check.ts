// Self-check screening tools (FR-27, Prompt 19): PHQ-9 (low mood) and GAD-7 (worry).
// These are screening questions, never a diagnosis. Results are shown in kind, simple words.
//
// Attribution: PHQ-9 and GAD-7 were developed by Drs. Robert L. Spitzer, Janet B.W. Williams, Kurt Kroenke
// and colleagues, with an educational grant from Pfizer Inc. No permission is required to reproduce,
// translate, display or distribute them.
//
// IMPORTANT (clinical): the English items are the standard wording. The Amharic and Afaan Oromo items here are
// working translations and are NOT the validated versions. `translationValidated` is false for them and the UI
// says so. Replace them with validated translations (for example the Amharic PHQ-9 validated in Ethiopia)
// after clinical review before launch.
import type { UiLocale as Locale } from "./constants";

export type SelfCheckTool = "PHQ9" | "GAD7";
export type SelfCheckBand = "minimal" | "mild" | "moderate" | "moderately_severe" | "severe";

interface ToolText {
  intro: string;
  items: string[];
  options: [string, string, string, string];
}

export interface SelfCheckDefinition {
  tool: SelfCheckTool;
  slug: "phq9" | "gad7";
  maxScore: number;
  /** Index of the item about self-harm. Any answer above 0 shows the crisis dialog first. */
  crisisItem: number | null;
  bands: { min: number; band: SelfCheckBand }[];
  text: Record<Locale, ToolText>;
  translationValidated: Record<Locale, boolean>;
}

const OPTIONS: Record<Locale, [string, string, string, string]> = {
  en: ["Not at all", "Several days", "More than half the days", "Nearly every day"],
  am: ["በፍጹም", "ለተወሰኑ ቀናት", "ከግማሽ በላይ ቀናት", "በየቀኑ ማለት ይቻላል"],
  om: ["Gonkumaa", "Guyyoota muraasa", "Guyyoota walakkaa ol", "Guyyaa hunda jechuun ni danda'ama"],
};

export const PHQ9: SelfCheckDefinition = {
  tool: "PHQ9",
  slug: "phq9",
  maxScore: 27,
  crisisItem: 8,
  bands: [
    { min: 20, band: "severe" },
    { min: 15, band: "moderately_severe" },
    { min: 10, band: "moderate" },
    { min: 5, band: "mild" },
    { min: 0, band: "minimal" },
  ],
  translationValidated: { en: true, am: false, om: false },
  text: {
    en: {
      intro: "Over the last 2 weeks, how often have you been bothered by any of the following problems?",
      items: [
        "Little interest or pleasure in doing things",
        "Feeling down, depressed, or hopeless",
        "Trouble falling or staying asleep, or sleeping too much",
        "Feeling tired or having little energy",
        "Poor appetite or overeating",
        "Feeling bad about yourself — or that you are a failure or have let yourself or your family down",
        "Trouble concentrating on things, such as reading the newspaper or watching television",
        "Moving or speaking so slowly that other people could have noticed? Or the opposite — being so fidgety or restless that you have been moving around a lot more than usual",
        "Thoughts that you would be better off dead or of hurting yourself in some way",
      ],
      options: OPTIONS.en,
    },
    am: {
      intro: "ባለፉት 2 ሳምንታት ውስጥ ከሚከተሉት ችግሮች በየትኛው ምን ያህል ጊዜ ተቸግረዋል?",
      items: [
        "ነገሮችን ለማድረግ ፍላጎት ወይም ደስታ ማጣት",
        "የመከፋት፣ የድባቴ ወይም ተስፋ የመቁረጥ ስሜት",
        "እንቅልፍ ለመተኛት ወይም ተኝቶ ለመቆየት መቸገር፣ ወይም ከመጠን በላይ መተኛት",
        "የድካም ስሜት ወይም የጉልበት ማነስ",
        "የምግብ ፍላጎት ማጣት ወይም ከመጠን በላይ መመገብ",
        "ስለራስዎ መጥፎ ስሜት — ወይም እንደወደቁ ወይም ራስዎን ወይም ቤተሰብዎን እንዳሳዘኑ መሰማት",
        "ነገሮች ላይ ትኩረት ማድረግ መቸገር፣ ለምሳሌ ጋዜጣ ማንበብ ወይም ቴሌቪዥን መመልከት",
        "ሌሎች ሊያስተውሉት በሚችል ደረጃ በዝግታ መንቀሳቀስ ወይም መናገር? ወይም በተቃራኒው — ከወትሮው በላይ መቅበዝበዝ ወይም አለመረጋጋት",
        "ቢሞቱ እንደሚሻል ወይም ራስዎን በሆነ መንገድ የመጉዳት ሃሳብ",
      ],
      options: OPTIONS.am,
    },
    om: {
      intro:
        "Torbaanota 2 darban keessatti, rakkoolee armaan gadii keessaa kamiin hammam yeroo baay'ee rakkatte?",
      items: [
        "Wantoota hojjechuuf fedhii ykn gammachuu xiqqaa qabaachuu",
        "Gadda, mufannaa ykn abdii kutachuu",
        "Rafuuf ykn rafanii turuuf rakkachuu, ykn baay'ee rafuu",
        "Dadhabbii ykn humna xiqqaa qabaachuu",
        "Fedhii nyaataa dhabuu ykn baay'ee nyaachuu",
        "Waa'ee ofii gadhee itti dhaga'amuu — ykn akka kufte ykn ofii ykn maatii kee gaddisiifte itti dhaga'amuu",
        "Wantoota irratti xiyyeeffachuuf rakkachuu, fakkeenyaaf gaazexaa dubbisuu ykn televizhinii ilaaluu",
        "Akka namoonni biroo hubachuu danda'anitti suuta sochoo'uu ykn dubbachuu? Ykn faallaa isaa — akka yeroo kaanii caalaa baay'ee sochoo'uu",
        "Yaada du'uun ni wayya jedhu ykn karaa kamiinuu of miidhuu",
      ],
      options: OPTIONS.om,
    },
  },
};

export const GAD7: SelfCheckDefinition = {
  tool: "GAD7",
  slug: "gad7",
  maxScore: 21,
  crisisItem: null,
  bands: [
    { min: 15, band: "severe" },
    { min: 10, band: "moderate" },
    { min: 5, band: "mild" },
    { min: 0, band: "minimal" },
  ],
  translationValidated: { en: true, am: false, om: false },
  text: {
    en: {
      intro: "Over the last 2 weeks, how often have you been bothered by the following problems?",
      items: [
        "Feeling nervous, anxious, or on edge",
        "Not being able to stop or control worrying",
        "Worrying too much about different things",
        "Trouble relaxing",
        "Being so restless that it is hard to sit still",
        "Becoming easily annoyed or irritable",
        "Feeling afraid, as if something awful might happen",
      ],
      options: OPTIONS.en,
    },
    am: {
      intro: "ባለፉት 2 ሳምንታት ውስጥ በሚከተሉት ችግሮች ምን ያህል ጊዜ ተቸግረዋል?",
      items: [
        "የመረበሽ፣ የጭንቀት ወይም የመጨናነቅ ስሜት",
        "መጨነቅን ማቆም ወይም መቆጣጠር አለመቻል",
        "ስለተለያዩ ነገሮች ከመጠን በላይ መጨነቅ",
        "ዘና ለማለት መቸገር",
        "ተረጋግቶ መቀመጥ እስኪያቅት ድረስ መቅበዝበዝ",
        "በቀላሉ መበሳጨት ወይም መናደድ",
        "አንድ መጥፎ ነገር የሚከሰት ያህል የፍርሃት ስሜት",
      ],
      options: OPTIONS.am,
    },
    om: {
      intro: "Torbaanota 2 darban keessatti, rakkoolee armaan gadiitiin hammam yeroo baay'ee rakkatte?",
      items: [
        "Sodaa, yaaddoo ykn dhiphina itti dhaga'amuu",
        "Yaaddoo dhaabuu ykn to'achuu dadhabuu",
        "Waa'ee wantoota adda addaa baay'ee yaaddahuu",
        "Boqochuuf rakkachuu",
        "Hanga taa'anii turuun ulfaatutti tasgabbii dhabuu",
        "Salphaatti aaruu ykn mufachuu",
        "Akka waan hamaan tokko ta'uuf jiru sodaachuu",
      ],
      options: OPTIONS.om,
    },
  },
};

export const SELF_CHECKS: Record<"phq9" | "gad7", SelfCheckDefinition> = { phq9: PHQ9, gad7: GAD7 };

export interface SelfCheckResult {
  tool: SelfCheckTool;
  score: number;
  band: SelfCheckBand;
  /** True if the self-harm item was answered above 0: show crisis help first. */
  crisis: boolean;
  /** Suggest booking or the matching flow (score 10 or more, or crisis). */
  suggestHelp: boolean;
}

/** Score answers (0–3 each). Throws if the answers do not fit the tool. */
export function scoreSelfCheck(def: SelfCheckDefinition, answers: number[]): SelfCheckResult {
  const n = def.text.en.items.length;
  if (answers.length !== n || answers.some((a) => !Number.isInteger(a) || a < 0 || a > 3))
    throw new Error(`Expected ${n} answers from 0 to 3`);
  const score = answers.reduce((a, b) => a + b, 0);
  const band = def.bands.find((b) => score >= b.min)!.band;
  const crisis = def.crisisItem != null && answers[def.crisisItem]! > 0;
  return { tool: def.tool, score, band, crisis, suggestHelp: crisis || score >= 10 };
}
