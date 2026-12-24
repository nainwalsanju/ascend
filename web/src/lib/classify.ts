/** Reads a job's title, location and text into the few facts Ascend filters on. Rules only, no AI. */

/** Raise this after changing a rule here or in skills.ts, so the next scan reads every job again instead of only the changed ones. */
export const RULES = 2;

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
  mobile: "Mobile",
  ai: "AI and machine learning",
  data: "Data and analytics",
  platform: "Platform and infrastructure",
  security: "Security",
  software: "General software",
  it: "IT and technical support",
  product: "Product and projects",
  design: "Design",
  marketing: "Marketing and content",
  sales: "Sales",
  support: "Customer service",
  finance: "Finance and accounts",
  hr: "HR and recruiting",
  legal: "Legal and risk",
  operations: "Operations and office",
  engineering: "Mechanical, electrical and civil",
  trades: "Factory, repair and skilled trades",
  logistics: "Delivery, driving and warehouse",
  hospitality: "Hotels, shops and food",
  health: "Healthcare",
  teaching: "Teaching and training",
  science: "Science and labs",
  other: "Other work",
} as const;
export type Role = keyof typeof ROLES;

export const ROLE_GROUPS: { name: string; roles: Role[] }[] = [
  { name: "Software and data", roles: ["backend", "frontend", "fullstack", "mobile", "ai", "data", "platform", "security", "software", "it"] },
  { name: "Business", roles: ["product", "design", "marketing", "sales", "support", "finance", "hr", "legal", "operations"] },
  { name: "Hands-on, public and care", roles: ["engineering", "trades", "logistics", "hospitality", "health", "teaching", "science", "other"] },
];

const SOFTWARE_RULES: [Role, RegExp][] = [
  ["fullstack", /full[- ]?stack/i],
  ["ai", /\b(ai|ml|llm|genai|agentic|agents?|machine learning|deep learning|research engineer|applied scientist|computer vision|nlp|inference)\b/i],
  ["platform", /\b(platform|infrastructure|infra|devops|sre|site reliability|cloud|kubernetes|systems|distributed|network|observability|production engineer|release|build|storage|database)\b/i],
  ["data", /\b(data (?:engineer|scientist|platform|warehouse|infrastructure)|analytics engineer|data scien\w+|big data|etl)\b/i],
  ["frontend", /\b(front[- ]?end|ui engineer|web engineer|react)\b/i],
  ["mobile", /\b(mobile|ios|android|react native|flutter)\b/i],
  ["it", /\b(forward deployed|deployed engineer|customer|technical services|professional services|implementation|field|public sector|sap|oracle|salesforce|dynamics|servicenow)\b/i],
  ["security", /\b(security|appsec|cryptograph\w+|identity|iam|detection)\b/i],
  ["backend", /\b(back[- ]?end|api|server|java|golang|python|\.net|dot net|payments?|core)\b/i],
];

// Read against the job's own name first ("Account Executive" in "Account Executive, Healthcare"), so a customer's industry is not taken for the job.
const OTHER_RULES: [Role, RegExp][] = [
  ["hr", /\brecruit\w*\b/i],
  ["ai", /\b(machine learning|deep learning|ai research\w*|applied researcher|post-training|pre-training|researcher,? .*(?:alignment|robustness|frontier|llms?|models?))\b/i],
  ["security", /\b(information security|cyber\w*|threat|soc analyst|infosec|security (?:analyst|manager|research\w*|consultant|operations|specialist|program))\b/i],
  ["it", /\bIT\b/],
  ["it", /\b(solutions? (?:engineer\w*|architect\w*|consultant)|sales engineer|pre-?sales|(?:technical|tech|product|it|application|desktop) support|support engineer|technical (?:account manager|consultant|specialist|architect|writer|solutions)|it (?:manager|specialist|administrator|support)|help ?desk|service desk|systems? admin\w*|sap|functional consultant|implementation (?:consultant|specialist|manager)|deployment (?:strategist|lead)|customer engineer|support systems|field cto|information technology)\b/i],
  ["hospitality", /\b(housekeep\w*|chef|commis?|cook|kitchen|steward\w*|waiter|waitress|guest|front (?:office|desk)|gsa|f ?& ?b|food (?:&|and) beverage|restaurant|outlet|barista|bartender|bar|banquet|butler|pastry|baker\w*|catering|concierge|spa|lifeguard|duty manager|hotel|retail (?:associate|assistant|store|manager|sales|supervisor)|store (?:manager|associate|supervisor|executive|assistant|lead|visual)|shop (?:assistant|manager)|cashier|sales advis[eo]r|visual merchandis\w+|hostess|dining|receptionist|bell ?(?:boy|desk|man)|room (?:attendant|division)s?|laundry|crew member)\b/i],
  ["health", /\b(nurs(?:e|es|ing)|doctor|physician|surgeon|medical|clinical|clinician|pharmac\w+|\w*therap(?:y|ist)|dental|dentist|patient|radiolog\w+|phlebotom\w+|caregiver|paramedic|optometr\w+|veterinar\w+|midwife|dietitian|hospital (?!ity))/i],
  ["logistics", /\b(drivers?(?=$| cum| partner| \()|(?:truck|bus|cab|van|taxi|personal|forklift|heavy|delivery) driver|delivery (?:partner|executive|associate|boy)|warehouse\w*|logistics?|courier|fleet|inventory|stores?(?= (?:and|&) receiving| keeper)|storekeeper|dispatch\w*|shipping|freight|picker|packer|forklift|material handl\w+|supply chain|receiving)\b/i],
  ["engineering", /\b(mechanical|electrical|electronics?|civil|hvac|hardware|rf|optical|asic|silicon|analog|vlsi|fpga|pcb|structural|thermal|hydraulics?|pneumatic|calibration|aerospace|avionics|chemical|manufacturing|industrial|process engineer\w*|quality engineer\w*|site engineer\w*|design engineer\w*|validation engineer|test engineer|field (?:service )?engineer\w*|maintenance engineer\w*|project engineer|datacenter|data center|critical facilit\w+|construction|surveyor)\b/i],
  ["design", /\b(designers?|design (?:lead|manager|director|systems?|program|intern)|ux|user experience|art director|creative (?:director|lead)|animat(?:or|ion)|illustrator|motion graphics|video (?:editor|producer)|photograph\w+|artist|creative)\b/i],
  ["trades", /\b(technicians?|operator|welder|electrician|plumber|fitter|machinist|carpenter|maintenance|assembl(?:er|y)|production|factory|plant|mechanic|painter|tailor|mason|labou?rer|fabricat\w+|grower|security (?:guard|officer|supervisor)|gardener|cleaner|janitor|cable|installer)\b/i],
  ["sales", /\b(sales|account (?:executive|manager|director|development)|business development|[bs]dr|kam|key accounts?)\b/i],
  ["marketing", /\b(marketing|brand|content|seo|sem|communications?|comms|public relations|pr manager|social media|copywriter|editor|writer|journalist|growth (?:manager|lead|hacker|associate|analyst|marketer)|marketer|events?|community|demand gen\w*|campaigns?|influencer|advertis\w+|developer (?:relations|advocate|evangelist|experience|education)|devrel|creative strategist)\b/i],
  ["finance", /\b(account(?:ant|ants|ing)|accounts? (?:payable|receivable|assistant|officer)|financ(?:e|ial)|tax\w*|audit\w*|treasury|payroll|billing|credit|controller|controlling|fp&a|underwrit\w*|collections?|actuar\w+|invest(?:ment|ments|ing|or)|wealth|bank(?:er|ing)|loan|lending|economist|cfo|fixed assets?|trader|trading|pricing|deal (?:desk|manager)|reconciliation|order[- ]to[- ]cash|procure[- ]to[- ]pay|expenses?)\b/i],
  ["hr", /\b(recruit\w*|talent|human resources?|hr|hrbp|people (?:partner|operations|ops|team|manager|business|&|and|experience|analytics|development|programs?|systems|consultant|lead|generalist)|sourcer|compensation|benefits|total rewards|learning (?:and|&) development|l&d|workforce)\b|\bpeople$/i],
  ["legal", /\b(legal|counsel|attorney|lawyer|paralegal|compliance|regulatory|privacy|contracts? manager|governance|(?:public )?policy|public affairs|government (?:affairs|relations)|risk|fraud|aml|kyc|ethics|company secretary|investigat(?:or|ions)|trust (?:and|&) safety)\b/i],
  ["support", /\b(customer (?:success|support|service|experience|care|operations|onboarding|solutions|advocate|education|insight)|(?:success|support) (?:specialist|agent|associate|representative|executive|manager|lead|consultant|coordinator|advisor)|call cent\w+|contact cent\w+|user operations|client (?:success|service|services|support|care|onboarding)|help cent\w+|process associate|email abuse)\b/i],
  ["sales", /\b(sales|account (?:executive|manager|director|management|lead|partner|development|strategist)|accounts? (?:executive|manager)|business development|[bs]dr|partner(?:ship|ships|s)?|alliances|territory|go[- ]?to[- ]?market|gtm|revenue|commercial|renewals?|relationship manager|client (?:partner|director|executive|manager)|channel|bid manager|reseller|named accounts?|hunter|enterprise|smb|enablement|area manager|vice president, (?:emea|apac|americas))\b/i],
  ["product", /\b((?:product|program(?:me)?|project|delivery|engagement|release|scrum|technical program) (?:manager|management|owner|lead|leader|master|director|head|operations|coordinator|analyst|strategy|specialist|marketing|executive|associate|intern)|(?:head|director|vp|vice president|manager|lead),? (?:of )?(?:product|programs?|projects?)|pmo|tpm|agile coach|products?)\b/i],
  ["data", /\b(data|analytics?|business intelligence|bi (?:developer|analyst)|statistic\w+|insights?|(?:business|research|reporting|quantitative) analyst|quant\w*)\b/i],
  ["teaching", /\b(teach(?:er|ing)|tutor|professor|lecturer|instructor|trainer|training|curriculum|educat(?:or|ion)|faculty|academic|coach|learning)\b/i],
  ["science", /\b(scientists?|research\w*|microbiolog\w+|chemists?|chemistry|biolog\w+|physicist|laborator\w+|lab|r&d|analytical|toxicolog\w+|genom\w+|bio\w+)\b/i],
  ["software", /\b(software|java|python|react|angular|\.net|dot ?net|embedded|c\+\+|full[- ]?stack|programming|outsystems|mainframe|cloud|linux|azure|aws|kubernetes|devops|web|apps?|api)\b/i],
  ["engineering", /\bengineer\w*\b/i],
  ["operations", /\b(operations?|ops|office|admin\w*|assistant|coordinator|strategy|strategic|strategists?|chief of staff|workplace|facilit\w+|procurement|purchas\w+|sourcing|buyer|planner|planning|general manager|management trainee|business (?:manager|operations|partner|transformation)|consultant|transformation|vendor|category manager|quality|analyst|specialist|executive|associate|intern|manager|director|head|lead)\b/i],
];

/** Titles arrive as "IN_RBAI_Deputy Manager_Logistics": underscores hide the words from the rules below. */
const plain = (title: string) => title.replace(/_/g, " ").replace(/\s+/g, " ").trim();

export function readRoles(rawTitle: string): Role[] {
  const title = plain(rawTitle);
  if (isSoftwareJob(title)) {
    const roles = SOFTWARE_RULES.filter(([, re]) => re.test(title)).map(([role]) => role);
    return roles.length ? roles : ["software"];
  }
  const [head] = title.split(/\s*[,(|@:]|\s+[-–—]\s+/);
  const vague = /^(?:(?:senior|sr\.?|junior|jr\.?|assistant|associate|deputy|staff|principal|lead|group|regional|global|general|interim|executive|vice|president|manager|director|head|specialist|analyst|associate|intern|consultant|executive|engineer|in|vp|of) ?)+$/i;
  for (const text of head && !vague.test(head) ? [head, title] : [title]) {
    const hit = OTHER_RULES.find(([, re]) => re.test(text));
    if (hit && !(text === head && head !== title && hit[0] === "operations")) return [hit[0]];
  }
  return ["other"];
}

export const LEVELS = {
  intern: "Internship",
  junior: "Junior",
  mid: "Mid level",
  senior: "Senior",
  staff: "Lead or expert",
  manager: "Manager",
} as const;
export type Level = keyof typeof LEVELS;

export function readLevel(rawTitle: string): Level {
  const title = plain(rawTitle);
  if (/\b(intern|internship|co-?op|apprentice)\b/i.test(title)) return "intern";
  if (/\b(manager|director|head of|vp|vice president)\b/i.test(title)) return "manager";
  if (/\b((?<!technical )staff(?! nurse)|principal|distinguished|fellow|architect|lead)\b/i.test(title)) return "staff";
  if (/\b(senior|sr\.?|iii|iv|l5|sde[- ]?(?:3|iii))\b/i.test(title)) return "senior";
  if (/\b(junior|jr\.?|graduate|new grad|entry[- ]level|early career|associate|trainee|sde[- ]?(?:1|i)|engineer i)\b/i.test(title)) return "junior";
  return "mid";
}

const SOFTWARE = /\b(engineer(?:ing)?|(?<!product |business |property )developer|architect|sre|devops|programmer|member of technical staff|mts|data scientist|applied scientist|research scientist|sdet|sde)\b/i;
const NOT_SOFTWARE =
  /\b((?:program|project|product) manager|developer relations|community|av engineer|recruit\w*|account|sales|presales|marketing|legal|counsel|people partner|human resources|finance|accounting|customer success|customer support|support engineer|field engineer|solutions? (?:engineer|architect|consultant)|deal|partner(?:ships?)?|mechanical|electrical|civil|hvac|facilit\w+|manufacturing|hardware|rf|optical|asic|silicon|analog|process engineer|technician|construction|supply chain|procurement|chemical|structural|thermal|validation engineer|test technician|datacenter|data center|critical facility|quality engineer|sales engineer|design engineer|calibration|hydraulics?|braking|vehicle|site engineer|project engineer|maintenance|industrial|automotive|aerospace|microbiolog\w*|chemist\w*|biolog\w*|toxicolog\w*|clinical|food)\b/i;

/** Software people build or run. A title with "engineer" in it can also be a bridge, a boiler or a sales job. */
export function isSoftwareJob(rawTitle: string): boolean {
  const title = plain(rawTitle);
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
