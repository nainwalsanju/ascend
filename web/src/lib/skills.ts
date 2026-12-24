/** Skills Ascend can recognise in a job post or a resume. Matching is plain text matching, never a guess. */
const VOCAB: [name: string, pattern?: string][] = [
  // languages
  ["Python"], ["Java", "java(?!\\s*script)"], ["Go", "golang|\\bGo\\b(?=\\s*(?:[,/)|.;]|and\\b|or\\b|programming|lang))"], ["Rust"],
  ["TypeScript"], ["JavaScript", "javascript|\\bES6\\b"], ["C++", "c\\+\\+"], ["C#", "c#|\\.net\\b"], ["Kotlin"], ["Swift"],
  ["Ruby", "ruby|rails"], ["PHP", "php|laravel"], ["Scala"], ["Elixir"], ["SQL", "sql"], ["Bash", "bash|shell script\\w*"],
  // web
  ["React", "react(?!\\s*native)(?:\\.?js)?"], ["React Native"], ["Next.js", "next\\.?js"], ["Vue", "vue(?:\\.?js)?"], ["Angular"],
  ["Node.js", "node\\.?js"], ["Express", "express\\.?js"], ["NestJS"], ["Tailwind CSS", "tailwind(?:\\s*css)?"], ["HTML and CSS", "html5?|css3?"],
  ["GraphQL"], ["REST APIs", "rest(?:ful)? ?apis?|restful"], ["gRPC"], ["WebSockets", "web ?sockets?"], ["Spring Boot", "spring ?boot|spring framework"],
  ["Django"], ["FastAPI"], ["Flask"], ["Flutter"], ["iOS", "\\biOS\\b"], ["Android"], ["Electron"], ["Web performance", "web performance|core web vitals"],
  // data stores
  ["PostgreSQL", "postgres(?:ql)?"], ["MySQL"], ["MongoDB"], ["Redis"], ["DynamoDB"], ["Cassandra"], ["Elasticsearch", "elastic ?search|opensearch"],
  ["Snowflake"], ["BigQuery"], ["Redshift"], ["ClickHouse"], ["Databricks"], ["Supabase"], ["SQLite"], ["Neo4j"],
  // systems and data movement
  ["Kafka"], ["RabbitMQ"], ["Spark", "(?:apache |py)?spark"], ["Flink"], ["Airflow"], ["dbt", "\\bdbt\\b"], ["Microservices", "micro-?services?"],
  ["Distributed systems", "distributed (?:systems?|computing)"], ["Event-driven design", "event[- ]driven"], ["System design", "systems? design"],
  ["Data pipelines", "data pipelines?|\\betl\\b"], ["Data modeling", "data model(?:l)?ing"], ["Search", "search (?:relevance|infrastructure|ranking)"],
  // cloud and operations
  ["AWS", "\\baws\\b|amazon web services"], ["Google Cloud", "\\bgcp\\b|google cloud"], ["Azure"], ["Docker"], ["Kubernetes", "kubernetes|\\bk8s\\b|\\beks\\b|\\bgke\\b"],
  ["Terraform"], ["Helm"], ["Ansible"], ["CI/CD", "ci ?/ ?cd|continuous (?:integration|delivery|deployment)"], ["GitHub Actions"], ["Linux"],
  ["Networking", "\\btcp/?ip\\b|network(?:ing)? protocols?"], ["Serverless"], ["Prometheus"], ["Grafana"], ["OpenTelemetry"], ["Datadog"],
  ["Observability"], ["Incident response", "incident (?:response|management)|on-?call"], ["Site reliability", "site reliability|\\bslos?\\b"],
  ["Cost optimization", "finops|cost optimi[sz]ation"],
  // AI
  ["Machine learning", "machine learning|\\bml\\b"], ["Deep learning"], ["PyTorch"], ["TensorFlow"], ["LLMs", "\\bllms?\\b|large language models?"],
  ["RAG", "\\brag\\b|retrieval[- ]augmented"], ["AI agents", "ai agents?|agentic|llm agents?|autonomous agents?"], ["Prompt engineering", "prompt(?:ing)? engineering"],
  ["Fine-tuning", "fine-?tun(?:e|ing)"], ["Model serving", "model serving|inference (?:infrastructure|serving|engine|optimi[sz]ation)|vllm"],
  ["Embeddings", "embeddings?|vector (?:db|databases?|search|store)s?"], ["LangChain", "langchain|langgraph"], ["MCP", "\\bmcp\\b|model context protocol"],
  ["Evals", "\\bevals?\\b|model evaluation"], ["CUDA", "cuda|gpu programming"], ["Computer vision"], ["NLP", "\\bnlp\\b|natural language processing"],
  ["MLOps", "ml ?ops"], ["Recommendation systems", "recommend(?:er|ation) systems?"],
  // practice
  ["Security", "application security|security engineering|threat model\\w*|penetration test\\w*"], ["Authentication", "oauth\\w*|\\bsso\\b|\\bsaml\\b|authentication"],
  ["Payments", "payments?(?: systems?| infrastructure| platform| processing)"], ["Multi-tenant SaaS", "multi-?tenan\\w+"], ["Automated testing", "test automation|automated test\\w*|unit test\\w*|\\btdd\\b"],
  ["Playwright", "playwright|cypress|selenium"], ["Accessibility", "accessibility|\\bwcag\\b"], ["Figma"], ["Agile", "agile|scrum"], ["Git", "\\bgit\\b"],
  ["Technical leadership", "tech(?:nical)? lead(?:ership)?|mentor(?:ing|ship)?"], ["Statistics", "statistics|statistical"], ["A/B testing", "a/b test\\w*|experimentation"],
  // office, money and people
  ["Excel", "Excel(?! (?:in|at|as|under|with)\\b)|(?:MS|ms|[Mm]icrosoft|[Aa]dvanced) excel"], ["PowerPoint", "power ?point"], ["Power BI", "power ?bi"], ["Tableau"], ["Looker"],
  ["SAP", "\\bSAP\\b"], ["Tally", "\\btally(?: erp| prime|\\b)"], ["Accounting", "accounting|book-?keeping"], ["GST", "\\bGST\\b"], ["Taxation", "taxation|\\btds\\b|income tax|tax (?:returns?|filing|compliance)"],
  ["Payroll"], ["Financial modelling", "financial model(?:l)?ing"], ["Budgeting", "budgeting|forecasting"], ["Audit", "\\baudit(?:s|ing)?\\b"], ["Reconciliation", "reconciliations?"], ["Accounts payable", "accounts? payable"],
  ["Accounts receivable", "accounts? receivable"], ["Credit analysis", "credit (?:analysis|assessment|underwriting)|underwriting"], ["Recruiting", "recruiting|recruitment|talent acquisition"], ["Employee relations", "employee relations"],
  ["Contract drafting", "contract (?:drafting|negotiation|review)|draft(?:ing)? (?:contracts|agreements)"], ["Compliance", "regulatory compliance|compliance (?:program|requirements|management)"], ["Data entry", "data entry"], ["Procurement"],
  ["Vendor management", "vendor (?:management|relations)"], ["Project management", "project management|\\bpmp\\b"], ["Product management", "product management"], ["Stakeholder management", "stakeholder management"], ["Six Sigma", "six sigma|lean manufacturing"],
  // selling, marketing and serving customers
  ["Salesforce"], ["HubSpot"], ["CRM", "\\bcrm\\b"], ["B2B sales", "b2b sales|enterprise sales|saas sales|solution selling"], ["Field sales", "field sales|outside sales"], ["Cold calling", "cold[- ]call\\w*|outbound (?:calls?|calling|prospecting)"],
  ["Lead generation", "lead gen\\w*|prospecting"], ["Negotiation", "negotiat(?:ion|ing|e)"], ["Account management", "account management"], ["Upselling", "up-?sell\\w*|cross-?sell\\w*"], ["Customer service", "customer (?:service|support|care)"],
  ["Customer success", "customer success"], ["SEO", "\\bseo\\b|search engine optimi[sz]ation"], ["Google Ads", "google ads|adwords|paid search|\\bsem\\b"], ["Social media", "social media"], ["Content writing", "content (?:writing|creation|strategy)|copy-?writing"],
  ["Email marketing", "email marketing|marketing automation"], ["Google Analytics", "google analytics|\\bga4\\b"], ["Brand management", "brand (?:management|strategy)"], ["Public relations", "public relations|media relations"], ["Event planning", "event (?:planning|management)"],
  ["Market research", "market research"], ["Partnerships", "partnership (?:development|management)|channel partners?"],
  // design and media
  ["Adobe Photoshop", "photoshop"], ["Adobe Illustrator", "adobe illustrator|illustrator(?=[,/)])"], ["Video editing", "video editing|premiere pro|after effects|final cut"], ["UX research", "ux research|user research|usability test\\w*"], ["Prototyping"], ["Canva"], ["Photography"],
  // engineering, making and moving things
  ["AutoCAD"], ["SolidWorks"], ["CATIA", "catia"], ["Revit"], ["MATLAB", "matlab|simulink"], ["PLC", "\\bplcs?\\b|scada"], ["Embedded C", "embedded c\\b|embedded software|firmware"], ["PCB design", "\\bpcb\\b"], ["Verilog", "verilog|\\bvhdl\\b|\\brtl\\b"], ["CNC machining", "\\bcnc\\b"],
  ["Welding"], ["Electrical wiring", "electrical wiring|wiring diagrams?"], ["HVAC", "\\bhvac\\b"], ["Preventive maintenance", "preventive maintenance|preventative maintenance"], ["Quality control", "quality control|quality assurance|\\biso 9001\\b"],
  ["Workplace safety", "\\behs\\b|\\bosha\\b|workplace safety|health and safety"], ["Inventory management", "inventory (?:management|control)|stock control"], ["Logistics"], ["Supply chain", "supply chain"], ["Forklift driving", "forklift"], ["Driving licence", "driv(?:ing|er'?s?) licen[cs]e"],
  // hotels, food, care, teaching and labs
  ["Housekeeping"], ["Front office", "front (?:office|desk)"], ["Food safety", "food safety|\\bhaccp\\b|\\bfssai\\b"], ["Cooking", "cooking|culinary|food preparation"], ["Bartending", "bartend\\w*|mixology"], ["Point of sale", "point[- ]of[- ]sale|\\bpos system\\w*"], ["Visual merchandising", "visual merchandis\\w+"],
  ["Nursing", "nursing"], ["Patient care", "patient care"], ["First aid", "first aid|\\bcpr\\b"], ["Clinical research", "clinical (?:research|trials?)"], ["Pharmacy", "pharmacy|pharmacist"], ["Medical coding", "medical (?:coding|billing)"],
  ["Teaching", "teaching"], ["Curriculum design", "curriculum (?:design|development)|lesson plan\\w*"], ["Training people", "training (?:delivery|programs?|staff)|train(?:ing)? (?:new )?(?:employees|team members)"], ["Laboratory work", "laborator(?:y|ies)|wet lab"], ["Microbiology"], ["HPLC", "\\bhplc\\b"], ["GMP", "\\bgmp\\b|\\bglp\\b"],
  // languages
  ["Hindi"], ["Spanish"], ["French"], ["German"], ["Japanese"], ["Korean"], ["Mandarin", "mandarin|chinese"], ["Arabic"], ["Portuguese"],
];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// "Go", "iOS", "SAP" and "Excel" are only right in this exact case; everything else ignores case
const CASED = new Set(["Go", "iOS", "SAP", "Excel"]);
const RULES = VOCAB.map(([name, pattern]) => ({
  name,
  re: new RegExp(`(?<![\\w+#])(?:${pattern ?? escape(name)})(?![\\w+#])`, CASED.has(name) ? "" : "i"),
}));

export const SKILLS = VOCAB.map(([name]) => name);
const KNOWN = new Map(SKILLS.map((s) => [s.toLowerCase(), s]));

export function findSkills(text: string): string[] {
  return RULES.filter((r) => r.re.test(text)).map((r) => r.name);
}

/** Keeps only skills Ascend knows, spelled its way: a made-up skill could never match a job. */
export function cleanSkills(input: string[]): string[] {
  return [...new Set(input.map((s) => KNOWN.get(s.trim().toLowerCase())).filter((s): s is string => !!s))].slice(0, 80);
}
