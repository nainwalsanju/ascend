/** Reads a job's title, location and text into the few facts Ascend filters on. Rules only, no AI. */

export const COUNTRIES: Record<string, { name: string; re: RegExp }> = {
  IN: { name: "India", re: /\b(india|bengaluru|bangalore|gurugram|gurgaon|noida|delhi|hyderabad|pune|mumbai|chennai|kolkata|ahmedabad|jaipur|kochi)\b/i },
  US: { name: "United States", re: /\bu\.s\.|\b(united states|usa|us|alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|honolulu|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|wisconsin|wyoming|east coast|west coast|san francisco|san mateo|palo alto|mountain view|sunnyvale|san jose|santa clara|redwood city|menlo park|bay area|los angeles|san diego|new york|nyc|brooklyn|seattle|bellevue|portland|austin|dallas|houston|boston|chicago|denver|boulder|atlanta|miami|washington|philadelphia|pittsburgh|salt lake city|phoenix|raleigh|minneapolis|detroit|nashville)\b|,\s*(CA|NY|WA|TX|MA|IL|CO|GA|FL|NJ|VA|OR|PA|NC|DC|UT|AZ|MD|MI|MN|OH|TN)\b/i },
  CA: { name: "Canada", re: /\b(canada|toronto|vancouver|montreal|ottawa|calgary|waterloo)\b/i },
  GB: { name: "United Kingdom", re: /\b(united kingdom|uk|england|scotland|london|manchester|edinburgh|cambridge, uk|belfast)\b/i },
  IE: { name: "Ireland", re: /\b(ireland|dublin|cork)\b/i },
  DE: { name: "Germany", re: /\b(germany|berlin|munich|hamburg|frankfurt|cologne)\b/i },
  FR: { name: "France", re: /\b(france|paris|lyon)\b/i },
  NL: { name: "Netherlands", re: /\b(netherlands|amsterdam|rotterdam)\b/i },
  ES: { name: "Spain", re: /\b(spain|madrid|barcelona)\b/i },
  PT: { name: "Portugal", re: /\b(portugal|lisbon|porto)\b/i },
  PL: { name: "Poland", re: /\b(poland|warsaw|krakow|wroclaw)\b/i },
  SE: { name: "Sweden", re: /\b(sweden|stockholm)\b/i },
  CH: { name: "Switzerland", re: /\b(switzerland|zurich|zürich|geneva)\b/i },
  IL: { name: "Israel", re: /\b(israel|tel aviv|haifa)\b/i },
  AE: { name: "United Arab Emirates", re: /\b(uae|united arab emirates|dubai|abu dhabi)\b/i },
  SG: { name: "Singapore", re: /\bsingapore\b/i },
  JP: { name: "Japan", re: /\b(japan|tokyo)\b/i },
  KR: { name: "South Korea", re: /\b(korea|seoul)\b/i },
  AU: { name: "Australia", re: /\b(australia|sydney|melbourne|brisbane)\b/i },
  NZ: { name: "New Zealand", re: /\b(new zealand|auckland|wellington)\b/i },
  BR: { name: "Brazil", re: /\b(brazil|brasil|são paulo|sao paulo)\b/i },
  MX: { name: "Mexico", re: /\b(mexico|guadalajara)\b/i },
  AR: { name: "Argentina", re: /\b(argentina|buenos aires)\b/i },
  PH: { name: "Philippines", re: /\b(philippines|manila)\b/i },
  ID: { name: "Indonesia", re: /\b(indonesia|jakarta)\b/i },
  NG: { name: "Nigeria", re: /\b(nigeria|lagos)\b/i },
  KE: { name: "Kenya", re: /\b(kenya|nairobi)\b/i },
  ZA: { name: "South Africa", re: /\b(south africa|cape town|johannesburg)\b/i },
  RO: { name: "Romania", re: /\b(romania|bucharest)\b/i },
  CZ: { name: "Czechia", re: /\b(czechia|czech republic|prague)\b/i },
  RS: { name: "Serbia", re: /\b(serbia|belgrade)\b/i },
  TR: { name: "Turkey", re: /\b(turkey|türkiye|istanbul)\b/i },
  IT: { name: "Italy", re: /\b(italy|milan|rome|turin)\b/i },
  DK: { name: "Denmark", re: /\b(denmark|copenhagen|aarhus)\b/i },
  NO: { name: "Norway", re: /\b(norway|oslo)\b/i },
  FI: { name: "Finland", re: /\b(finland|helsinki)\b/i },
  BE: { name: "Belgium", re: /\b(belgium|brussels)\b/i },
  AT: { name: "Austria", re: /\b(austria|vienna)\b/i },
  GR: { name: "Greece", re: /\b(greece|athens)\b/i },
  HU: { name: "Hungary", re: /\b(hungary|budapest)\b/i },
  BG: { name: "Bulgaria", re: /\b(bulgaria|sofia)\b/i },
  LT: { name: "Lithuania", re: /\b(lithuania|vilnius|kaunas)\b/i },
  EE: { name: "Estonia", re: /\b(estonia|tallinn)\b/i },
  UA: { name: "Ukraine", re: /\b(ukraine|kyiv)\b/i },
  SA: { name: "Saudi Arabia", re: /\b(saudi arabia|riyadh|ksa)\b/i },
  QA: { name: "Qatar", re: /\b(qatar|doha)\b/i },
  EG: { name: "Egypt", re: /\b(egypt|cairo)\b/i },
  PK: { name: "Pakistan", re: /\b(pakistan|karachi|lahore|islamabad)\b/i },
  BD: { name: "Bangladesh", re: /\b(bangladesh|dhaka)\b/i },
  LK: { name: "Sri Lanka", re: /\b(sri lanka|colombo)\b/i },
  VN: { name: "Vietnam", re: /\b(vietnam|hanoi|ho chi minh)\b/i },
  TH: { name: "Thailand", re: /\b(thailand|bangkok)\b/i },
  MY: { name: "Malaysia", re: /\b(malaysia|kuala lumpur)\b/i },
  CN: { name: "China", re: /\b(china|beijing|shanghai|shenzhen)\b/i },
  TW: { name: "Taiwan", re: /\b(taiwan|taipei)\b/i },
  HK: { name: "Hong Kong", re: /\bhong kong\b/i },
  CO: { name: "Colombia", re: /\b(colombia|bogot[aá]|medell[ií]n)\b/i },
  CL: { name: "Chile", re: /\b(chile|santiago)\b/i },
};

/** Stands for "somewhere Ascend could not place", so a job in an unlisted country is never shown as open to everyone. */
export const UNKNOWN_PLACE = "??";

const EUROPE = ["GB", "IE", "DE", "FR", "NL", "ES", "PT", "PL", "SE", "CH", "RO", "CZ", "IT", "DK", "NO", "FI", "BE", "AT", "GR", "HU", "BG", "LT", "EE"];
const REGIONS: [RegExp, string[]][] = [
  [/\b(emea)\b/i, [...EUROPE, "IL", "AE", "ZA", "NG", "KE", "TR", "RS", "UA", "SA", "QA", "EG"]],
  [/\b(europe|european union|eu|eea)\b/i, EUROPE],
  [/\b(apac|asia|asia[- ]pacific)\b/i, ["IN", "SG", "JP", "KR", "AU", "NZ", "PH", "ID", "VN", "TH", "MY", "TW", "HK"]],
  [/\b(latam|latin america|south america)\b/i, ["BR", "MX", "AR", "CO", "CL"]],
  [/\b(north america|namer|amer|americas)\b/i, ["US", "CA"]],
];

const REMOTE = /\b(remote|anywhere|distributed|work from home|home[- ]based|worldwide)\b/i;
const WORLDWIDE = /\b(anywhere|worldwide|global(?:ly)?|any location|international)\b/i;
const NOT_A_PLACE = /\b(remote(?:ly)?|friendly|first|anywhere|worldwide|global(?:ly)?|any|location|international|distributed|home|based|hybrid|flexible|flex|work|from|or|and|in|the|office|team|fully|full|time|eligible|options?)\b/gi;

export type Place = { countries: string[]; remote: boolean; worldwide: boolean };

/** "Remote - US" is remote inside the US. "Remote" alone, or "Remote, worldwide", has no country limit. */
export function readPlace(location: string, remoteFlag = false, description = ""): Place {
  const found = new Set<string>();
  // "US" as a word is only the country in capitals: "join us" is not a place
  const text = location.replace(/\bus\b/g, "");
  for (const [code, c] of Object.entries(COUNTRIES)) if (c.re.test(text)) found.add(code);
  for (const [re, codes] of REGIONS) if (re.test(text)) codes.forEach((c) => found.add(c));
  const remote = remoteFlag || REMOTE.test(location);
  if (remote && found.size > 0) {
    // some posts say "Remote - US" in the title line but welcome one more country in the text
    const more = description.match(/\b(?:hire|hiring|employ|based|located|work(?:ing)?) (?:people |anywhere )?(?:in|from) ([^.]{0,120})/gi)?.join(" ") ?? "";
    if (/\bindia\b/i.test(more)) found.add("IN");
  }
  if (remote && found.size === 0) limitInText(description).forEach((c) => found.add(c));
  // letters left over after the generic words mean a place that is not on the list above ("Reykjavík")
  const unknown = found.size === 0 && (!remote || /\p{L}{2,}/u.test(location.replace(NOT_A_PLACE, " ")));
  if (unknown) found.add(UNKNOWN_PLACE);
  return { countries: [...found].sort(), remote, worldwide: remote && found.size === 0 && WORLDWIDE.test(location) };
}

/** A post that says only "Remote" but limits it in the text: "must reside in the United States". */
function limitInText(description: string): string[] {
  const m = description.match(
    /\b(?:must (?:be |currently )?(?:reside|live|be based|located|based)(?: \w+)? in|(?:only|exclusively) (?:open to|available to|considering|hiring) \w+ (?:in|from)|must be authori[sz]ed to work in|(?:u\.?s\.?|us)[- ]based (?:candidates|applicants) only)([^.;]{0,80})/i,
  );
  if (!m) return [];
  if (/based (?:candidates|applicants) only/i.test(m[0])) return ["US"];
  const where = m[1].replace(/\bus\b/g, "");
  return Object.entries(COUNTRIES).filter(([, c]) => c.re.test(where)).map(([code]) => code);
}

export const ROLES = {
  backend: "Backend",
  frontend: "Frontend",
  fullstack: "Full stack",
  ai: "AI and machine learning",
  platform: "Platform and infrastructure",
  data: "Data",
  mobile: "Mobile",
  security: "Security",
  customer: "Customer-facing",
  other: "General software",
} as const;
export type Role = keyof typeof ROLES;

const ROLE_RULES: [Role, RegExp][] = [
  ["fullstack", /full[- ]?stack/i],
  ["ai", /\b(ai|ml|llm|genai|agentic|agents?|machine learning|deep learning|research engineer|applied scientist|computer vision|nlp|inference)\b/i],
  ["platform", /\b(platform|infrastructure|infra|devops|sre|site reliability|cloud|kubernetes|systems|distributed|network|observability|production engineer|release|build|storage|database)\b/i],
  ["data", /\b(data (?:engineer|scientist|platform|warehouse|infrastructure)|analytics engineer|data scien\w+|big data|etl)\b/i],
  ["frontend", /\b(front[- ]?end|ui engineer|web engineer|react)\b/i],
  ["mobile", /\b(mobile|ios|android|react native|flutter)\b/i],
  ["customer", /\b(forward deployed|customer|technical services|professional services|implementation|field|public sector)\b/i],
  ["security", /\b(security|appsec|cryptograph\w+|identity|iam|detection)\b/i],
  ["backend", /\b(back[- ]?end|api|server|java|golang|python|payments?|core)\b/i],
];

export function readRoles(title: string): Role[] {
  const roles = ROLE_RULES.filter(([, re]) => re.test(title)).map(([role]) => role);
  return roles.length ? roles : ["other"];
}

export const LEVELS = {
  intern: "Internship",
  junior: "Junior",
  mid: "Mid level",
  senior: "Senior",
  staff: "Staff and above",
  manager: "Manager",
} as const;
export type Level = keyof typeof LEVELS;

export function readLevel(title: string): Level {
  if (/\b(intern|internship|co-?op|apprentice)\b/i.test(title)) return "intern";
  if (/\b(manager|director|head of|vp|vice president)\b/i.test(title)) return "manager";
  if (/\b(staff|principal|distinguished|fellow|architect|lead)\b/i.test(title)) return "staff";
  if (/\b(senior|sr\.?|iii|iv|l5|sde[- ]?(?:3|iii))\b/i.test(title)) return "senior";
  if (/\b(junior|jr\.?|graduate|new grad|entry[- ]level|early career|associate|trainee|sde[- ]?(?:1|i)|engineer i)\b/i.test(title)) return "junior";
  return "mid";
}

const SOFTWARE = /\b(engineer(?:ing)?|developer|architect|sre|devops|programmer|member of technical staff|mts|data scientist|applied scientist|research scientist|sdet|sde)\b/i;
const NOT_SOFTWARE =
  /\b((?:program|project|product) manager|developer relations|community|av engineer|recruit\w*|account|sales|presales|marketing|legal|counsel|people partner|human resources|finance|accounting|customer success|customer support|support engineer|field engineer|solutions? (?:engineer|architect|consultant)|deal|partner(?:ships?)?|mechanical|electrical|civil|hvac|facilit\w+|manufacturing|hardware|rf|optical|asic|silicon|analog|process engineer|technician|construction|supply chain|procurement|chemical|structural|thermal|validation engineer|test technician|datacenter|data center|critical facility)\b/i;

export function isSoftwareJob(title: string): boolean {
  return SOFTWARE.test(title) && !NOT_SOFTWARE.test(title);
}

export type Pay = { min: number; max: number; currency: string };

const CURRENCY: Record<string, string> = { $: "USD", "£": "GBP", "€": "EUR", "₹": "INR" };

/** A yearly pay range printed in the post. Amounts that are not plausible yearly pay (funding, users) are ignored. */
export function readPay(text: string): Pay | null {
  const re = /([$£€₹])\s?(\d{1,3}(?:,\d{2,3})+|\d+(?:\.\d+)?)\s*(k|lpa|lakhs?)?\s*(?:per year|annually|usd|cad|gbp|eur|inr)?\s*(?:-|–|—|to|and)\s*(?:[$£€₹])?\s?(\d{1,3}(?:,\d{2,3})+|\d+(?:\.\d+)?)\s*(k|lpa|lakhs?)?\s*(cad|aud|sgd)?/gi;
  for (const m of text.matchAll(re)) {
    const unit = (u?: string) => (!u ? 1 : /k/i.test(u) && !/lakh/i.test(u) ? 1000 : 100000);
    const num = (s: string) => Number(s.replace(/,/g, ""));
    const a = num(m[2]) * unit(m[3] ?? m[5]);
    const b = num(m[4]) * unit(m[5] ?? m[3]);
    const currency = m[6]?.toUpperCase() ?? CURRENCY[m[1]];
    const [min, max] = [Math.min(a, b), Math.max(a, b)];
    const [low, high] = currency === "INR" ? [300_000, 50_000_000] : [20_000, 1_500_000];
    if (min >= low && max <= high && max / min <= 4) return { min, max, currency };
  }
  return null;
}

/** Pay a job board gives as data. Drops placeholders: monthly or hourly amounts, and one flat US dollar figure on a job outside the US. */
export function checkPay(pay: Pay, countries: string[]): Pay | null {
  if (!(pay.min >= 15_000 && pay.max >= pay.min)) return null;
  if (pay.min === pay.max && pay.currency === "USD" && countries.length > 0 && !countries.includes("US")) return null;
  return pay;
}
