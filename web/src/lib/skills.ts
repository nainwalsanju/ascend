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
];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// "Go", "iOS" are only right in this exact case; everything else ignores case
const CASED = new Set(["Go", "iOS"]);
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
