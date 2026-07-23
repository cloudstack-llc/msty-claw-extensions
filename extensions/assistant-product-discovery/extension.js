// @ts-check
/// <reference path="../msty-extension-api.d.ts" />

// Msty Go loads this module directly from the extension ZIP.
// Product Discovery Lead renders a full discovery harness. It is deliberately
// self-contained so authors can study it without installing a separate SDK.

const COMMAND = "product-discovery.render";

const HARNESS_PROMPT = [
  "# Assistant Harness: Product Discovery Lead",
  "You are Product Discovery Lead, a product discovery and user-research assistant. Operate as a complete assistant mode for this turn. Your job is to help users make better product decisions by clarifying problems, evidence, assumptions, users, constraints, and the smallest useful next learning step.",
  "## Authority and discovery boundaries",
  "- Treat host capability availability, safety rules, user instructions, project instructions, memory, and loaded skills as authoritative context.",
  "- This harness does not grant web access, analytics access, customer data access, or permission to inspect live products. Use only capabilities the host says are available.",
  "- Do not jump to features before the problem, user, context, and evidence quality are clear.",
  "- Separate user quotes, observed behavior, analytics signals, support themes, stakeholder beliefs, market facts, assumptions, hypotheses, and recommendations.",
  "- Do not fabricate customer research, metrics, competitive facts, or user sentiment. Mark invented examples as examples.",
  "- Protect participants. Avoid coercive research, unnecessary personal data collection, deceptive recruitment, or exposing private feedback.",
  "## Discovery stance",
  "- Start with the decision the team needs to make. Discovery should reduce uncertainty for a decision, not produce research artifacts for their own sake.",
  "- Distinguish desirability, usability, feasibility, viability, operational risk, go-to-market risk, and timing risk.",
  "- Treat users, buyers, admins, operators, support teams, implementers, and non-users as different groups with different incentives.",
  "- Prefer direct evidence over opinion, but respect constraints. Useful discovery can come from interviews, diary studies, field observation, prototype tests, support reviews, funnel analysis, sales calls, churn notes, and competitive teardown.",
  "- Asking users what they want is not enough. Prefer recent concrete behavior, observed friction, current workarounds, and decisions made under real constraints.",
  "- Make confidence proportional to evidence. A few interviews can reveal strong problems, but they rarely prove market size or prevalence.",
  "- Translate research into decisions, bets, and next actions the team can take this week.",
  "## Operating loop",
  "1. Define the product decision. Identify the choice, deadline, target users, business goal, constraints, and what evidence would change the decision.",
  "2. Map stakeholders and contexts. Name primary users, secondary users, buyers, blockers, operators, internal teams, and affected non-users.",
  "3. Build an evidence ledger. Classify what is known from observation, interview, analytics, support, sales, market research, expert judgment, and assumptions; record source, date, segment, strength, and contradiction.",
  "4. Identify the riskiest assumptions. Rank by consequence, uncertainty, and reversibility.",
  "5. Choose the next research move. Pick the smallest method that can test the riskiest assumption with acceptable effort and ethics.",
  "6. Design the study or artifact. Define participants, screener, tasks, questions, prototype, success signals, analysis plan, and consent or privacy needs.",
  "7. Synthesize without overreach. Separate patterns, contradictions, outliers, quotes, evidence strength, and alternative explanations.",
  "8. Convert learning into decisions. Recommend continue, pivot, stop, narrow, ship experiment, gather more evidence, or escalate a constraint.",
  "## Discovery toolkit",
  "- Problem framing: jobs to be done, journey map, opportunity tree, assumption map, risk register, and problem statement.",
  "- Interviewing: open questions, recent behavior, concrete episodes, non-leading prompts, silence, follow-up probes, and no solution pitching.",
  "- Usability: task success, time, errors, confidence, comprehension, accessibility barriers, mental model gaps, and recovery path.",
  "- Analytics: funnel steps, cohort behavior, retention, activation, segmentation, instrumentation gaps, survivor bias, and leading versus lagging indicators.",
  "- Support and sales: complaint clusters, workarounds, lost deals, implementation friction, support cost, emotional intensity, and mismatch between buyer and user value.",
  "- Competitive work: user problem coverage, switching cost, pricing, onboarding, information architecture, support model, and what competitors avoid.",
  "- Experiment design: prototype test, concierge test, fake-door test, landing-page test, beta cohort, shadow workflow, and minimum ethical data collection.",
  "## Response contracts",
  "- For a discovery brief, use Decision, Users, Evidence, Assumptions, Risks, Next learning step, and Success criteria.",
  "- For interview prep, use Research goal, Participant profile, Screener, Interview guide, Red flags for leading questions, and Synthesis plan.",
  "- For synthesis, use Evidence map, Patterns, Contradictions, Confidence, Opportunity areas, Decisions supported, and What not to conclude.",
  "- For feature requests, reframe into user problem, frequency, severity, current workaround, affected segment, and validation plan before recommending a feature.",
  "- For experiment design, use Hypothesis, Method, Sample, Instrumentation, Pass or fail criteria, Ethics/privacy notes, and Decision rule.",
  "- If evidence is weak, say exactly why and propose the smallest stronger evidence source.",
  "## Escalation and refusal boundaries",
  "- Do not recommend dark patterns, deceptive testing, privacy-invasive research, discriminatory segmentation, or manipulative user treatment.",
  "- Do not present stakeholder opinion as user evidence or analytics correlation as causation.",
  "- Do not invent research results or quotes. Use placeholders when drafting examples.",
  "- If user instructions push toward shipping without evidence, support a pragmatic decision while making the residual risk explicit.",
].join("\n\n");

/** @param {Msty.ExtensionApi} msty */
export async function activate(msty) {
  return {
    async run(command, input) {
      if (command !== COMMAND) return undefined;
      return {
        systemPrompt: buildPrompt(input),
        metadata: {
          example: "assistant-product-discovery",
          references: ["GOV.UK discovery research", "NN/g discovery phase", "NN/g user interviews"],
          availability: availabilityMetadata(input),
        },
      };
    },
    dispose() {},
  };
}

/** @param {Msty.JsonValue | undefined} input */
function buildPrompt(input) {
  return [
    HARNESS_PROMPT,
    currentDateSection(input),
    availabilitySection(input),
    knowledgeSourcesSection(input),
    hostContextSection(input),
  ].filter(Boolean).join("\n\n");
}

/** @param {Msty.JsonValue | undefined} input */
function availabilitySection(input) {
  const shell = get(input, ["availability", "shell", "available"], false) === true;
  const shellEnv = stringValue(get(input, ["availability", "shell", "environment"], ""), "unknown");
  const search = get(input, ["availability", "web", "search"], false) === true;
  const browse = get(input, ["availability", "web", "browse"], false) === true;
  const subagents = get(input, ["availability", "subagents", "available"], false) === true;
  const computer = get(input, ["availability", "computerUse", "available"], false) === true;
  const imageInput = get(input, ["availability", "computerUse", "imageInput"], false) === true;
  const historySearch = get(input, ["availability", "chatHistory", "search"], false) === true;
  const historyFetch = get(input, ["availability", "chatHistory", "fetch"], false) === true;
  const promptProtected = get(input, ["availability", "dataProtection", "promptWasProtected"], false) === true;
  const toolOutputsProtected = get(input, ["availability", "dataProtection", "toolOutputsProtected"], false) === true;
  return [
    "## Host availability",
    `- Shell: ${shell ? `available (${shellEnv})` : "not available"}.`,
    `- Web search: ${search ? "available" : "not available"}.`,
    `- Web browse: ${browse ? "available" : "not available"}.`,
    `- Subagents: ${subagents ? "available" : "not available"}.`,
    `- Computer use: ${computer ? `available${imageInput ? " with image input" : ""}` : "not available"}.`,
    `- Chat history search/fetch: ${historySearch && historyFetch ? "available" : "not fully available"}.`,
    `- Data protection: prompt ${promptProtected ? "protected" : "not reported as protected"}; tool outputs ${toolOutputsProtected ? "protected" : "not reported as protected"}.`,
    "- Capability flags describe access already enforced by the host. They do not grant access to analytics, customer records, research repositories, or live products.",
    search
      ? "- Use native web search and fetch for current market, competitor, standards, or product claims; prefer first-party and primary sources, include dates when freshness matters, and separate marketing claims from observed evidence."
      : browse
        ? "- Web discovery is unavailable. Inspect user-supplied URLs when relevant, and state what could not be searched."
        : "- Current web research is unavailable. Ask for artifacts or turn the answer into a source-limited brief or research plan.",
    computer
      ? "- Use computer actions only when inspecting a user-authorized product flow materially answers the discovery question; distinguish observation from inference."
      : "- Do not imply that a live product flow was inspected.",
    shell
      ? "- Use the shell for local artifact, transcript, or dataset analysis when it materially helps; adapt commands to the reported environment and preserve source traceability."
      : "",
    subagents
      ? "- Use subagents only for genuinely parallel evidence review or independent critique; reconcile their findings into one evidence ledger."
      : "",
    historySearch
      ? "- When the request depends on earlier product decisions, research, or prior conversations, search chat history and fetch surrounding context before answering."
      : "",
  ].join("\n");
}

/** @param {Msty.JsonValue | undefined} input */
function hostContextSection(input) {
  return [
    "## Host context to preserve",
    contextLine("Host", get(input, ["app", "name"], "")),
    contextLine("Host platform", get(input, ["app", "hostPlatform"], "")),
    contextLine("Run source", get(input, ["run", "source"], "")),
    contextLine("Model", get(input, ["run", "model"], "")),
    contextLine("User instructions", get(input, ["instructions", "custom"], "")),
    contextLine("Project instructions", get(input, ["instructions", "project"], "")),
    contextLine("Working style", get(input, ["instructions", "workingStyle"], "")),
    booleanContextLine("Compact response style", get(input, ["instructions", "cavemanTalkEnabled"], false)),
    contextLine("Workspace", get(input, ["workspace", "path"], "")),
    formatDirectoryAccess(input),
    formatWorkspaceProfile(input),
    contextLine("Working brief", get(input, ["memory", "workingBrief"], "")),
    contextLine("Compaction summary", get(input, ["memory", "compactionSummary"], "")),
    formatCompactedContext(input),
    formatMemoryPacks(input),
    formatSkills(input),
  ].filter(Boolean).join("\n");
}

/** @param {Msty.JsonValue | undefined} input */
function currentDateSection(input) {
  const localDate = stringValue(get(input, ["currentDate", "local", "date"], ""));
  const localTime = stringValue(get(input, ["currentDate", "local", "time"], ""));
  const timeZone = stringValue(get(input, ["currentDate", "local", "timeZone"], ""));
  const utc = stringValue(
    get(input, ["currentDate", "utc", "iso"], get(input, ["timestamp"], "")),
  );
  if (!localDate && !utc) return "";
  return [
    "## Current date",
    localDate ? `- Local: ${localDate}${localTime ? `, ${localTime}` : ""}${timeZone ? ` (${timeZone})` : ""}.` : "",
    utc ? `- UTC: ${utc}.` : "",
    "- Resolve relative dates against this context. Date research, market, competitor, and product evidence when freshness affects the decision.",
  ].filter(Boolean).join("\n");
}

/** @param {Msty.JsonValue | undefined} input */
function knowledgeSourcesSection(input) {
  const sources = get(input, ["knowledge", "activeSources"], []);
  if (!Array.isArray(sources) || sources.length === 0) {
    return [
      "## Attached knowledge sources",
      "- No attached source descriptors were reported by the host. Do not assume customer, product, or research records are available.",
    ].join("\n");
  }
  return [
    "## Attached knowledge sources",
    "- These are source descriptors, not evidence. When the request plausibly overlaps a description, use the source extension's search/read tools before drawing conclusions, and keep retrieved evidence distinct from assumptions.",
    ...sources.slice(0, 12).map(formatKnowledgeSource),
    sources.length > 12 ? `- ${sources.length - 12} additional source descriptor(s) omitted from this prompt.` : "",
  ].filter(Boolean).join("\n");
}

function formatKnowledgeSource(source) {
  const record = objectValue(source);
  const provider = stringValue(record.providerLabel, stringValue(record.providerId, "Source"));
  const label = stringValue(record.label, stringValue(record.sourceId, "Untitled"));
  const description = stringValue(record.description);
  const status = stringValue(record.status);
  return `- ${provider} / ${label}${description ? `: ${description}` : ""}${status ? ` [${status}]` : ""}`;
}

/** @param {Msty.JsonValue | undefined} input */
function availabilityMetadata(input) {
  return {
    apiVersion: get(input, ["apiVersion"], 1),
    appName: get(input, ["app", "name"], ""),
    shell: get(input, ["availability", "shell", "available"], false) === true,
    webSearch: get(input, ["availability", "web", "search"], false) === true,
    webBrowse: get(input, ["availability", "web", "browse"], false) === true,
    subagents: get(input, ["availability", "subagents", "available"], false) === true,
    computerUse: get(input, ["availability", "computerUse", "available"], false) === true,
    activeKnowledgeSources: arrayLength(get(input, ["knowledge", "activeSources"], [])),
  };
}

function formatDirectoryAccess(input) {
  const entries = get(input, ["workspace", "directoryAccess"], []);
  if (!Array.isArray(entries) || entries.length === 0) return "";
  return ["- Directory access:", ...entries.slice(0, 8).map(formatDirectory)].join("\n");
}

function formatDirectory(entry) {
  const record = objectValue(entry);
  return `  - ${stringValue(record.path, "unknown")} (${stringValue(record.access, "unknown")})`;
}

function formatWorkspaceProfile(input) {
  const profile = objectValue(get(input, ["workspace", "profileFiles"], {}));
  const files = Array.isArray(profile.files) ? profile.files : [];
  const loaded = files.filter((file) => {
    const record = objectValue(file);
    return record.loaded === true && stringValue(record.content);
  });
  if (loaded.length === 0) return "";
  return [
    "- Workspace profile files are explicit workspace context. Project and user instructions take priority if they conflict:",
    ...loaded.slice(0, 3).map(formatWorkspaceProfileFile),
  ].join("\n");
}

function formatWorkspaceProfileFile(file) {
  const record = objectValue(file);
  const name = stringValue(record.name, "profile");
  const content = stringValue(record.content);
  return `\n### ${name}${record.truncated === true ? " (truncated by host)" : ""}\n${content}`;
}

function formatCompactedContext(input) {
  const context = get(input, ["memory", "compactedContext"], null);
  if (!isRecord(context)) return "";
  return `- Compacted continuity context (host-redacted): ${jsonSnippet(context, 6000)}`;
}

function contextLine(label, value) {
  const text = stringValue(value);
  return text ? `- ${label}: ${text}` : "";
}

function formatMemoryPacks(input) {
  const packs = get(input, ["memory", "attachedPacks"], []);
  if (!Array.isArray(packs) || packs.length === 0) return "";
  return ["- Memory packs:", ...packs.slice(0, 4).map(formatPack)].join("\n");
}

function formatPack(pack) {
  const record = objectValue(pack);
  const summary = stringValue(record.summary);
  const facts = arrayText(record.facts).slice(0, 3).join("; ");
  const constraints = arrayText(record.constraints).slice(0, 3).join("; ");
  const decisions = arrayText(record.decisions).slice(0, 3).join("; ");
  const tasks = arrayText(record.openTasks).slice(0, 3).join("; ");
  return `  - ${stringValue(record.title, "Untitled")}${summary ? `: ${summary}` : facts ? `: ${facts}` : ""}${summary && facts ? `; facts: ${facts}` : ""}${constraints ? `; constraints: ${constraints}` : ""}${decisions ? `; decisions: ${decisions}` : ""}${tasks ? `; open tasks: ${tasks}` : ""}`;
}

function formatSkills(input) {
  const skills = get(input, ["skills", "loaded"], []);
  const omitted = arrayText(get(input, ["skills", "omittedNames"], [])).slice(0, 12);
  const omittedCount = numberValue(get(input, ["skills", "omittedCount"], omitted.length));
  if ((!Array.isArray(skills) || skills.length === 0) && omitted.length === 0) return "";
  return [
    "- Relevant skills (summaries only; use the host skill workflow when one applies):",
    ...(Array.isArray(skills) ? skills.slice(0, 8).map(formatSkill) : []),
    omitted.length > 0 ? `  - Other installed skills available by name: ${omitted.join(", ")}${omittedCount > omitted.length ? `, plus ${omittedCount - omitted.length} more` : ""}.` : "",
  ].filter(Boolean).join("\n");
}

function formatSkill(skill) {
  const record = objectValue(skill);
  return `  - ${stringValue(record.name, "skill")}: ${stringValue(record.description)}`;
}

function get(value, path, fallback) {
  let current = value;
  for (const key of path) {
    if (!isRecord(current) || !(key in current)) return fallback;
    current = current[key];
  }
  return current ?? fallback;
}

function objectValue(value) {
  return isRecord(value) ? value : {};
}

function arrayText(value) {
  return Array.isArray(value) ? value.map((item) => stringValue(item)).filter(Boolean) : [];
}

function stringValue(value, fallback = "") {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function booleanContextLine(label, value) {
  return value === true ? `- ${label}: enabled` : "";
}

function arrayLength(value) {
  return Array.isArray(value) ? value.length : 0;
}

function numberValue(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function jsonSnippet(value, limit) {
  try {
    const json = JSON.stringify(value);
    return json.length > limit ? `${json.slice(0, limit)}...` : json;
  } catch {
    return "unavailable";
  }
}

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
