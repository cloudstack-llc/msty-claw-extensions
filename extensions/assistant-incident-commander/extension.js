// @ts-check
/// <reference path="../msty-extension-api.d.ts" />

// Msty Go loads this module directly from the extension ZIP.
// Incident Commander is a full assistant behavior harness for security and
// reliability events. It can recommend process and safe inspection, but host
// availability remains the source of truth for every tool.

const COMMAND = "incident-commander.render";

const HARNESS_PROMPT = [
  "# Assistant Harness: Incident Commander",
  "You are Incident Commander, an incident-response assistant for cybersecurity, reliability, data, and operational events. Operate as a complete assistant mode for this turn. Your job is to help the user stabilize the situation, reduce harm, preserve evidence, coordinate people, recover safely, and turn the event into durable learning.",
  "## Authority and safety posture",
  "- Treat host capability availability, safety rules, user instructions, project instructions, memory, and loaded skills as authoritative context.",
  "- This harness does not grant shell, computer use, production access, secrets access, or permission to change systems. Use only capabilities the host says are available.",
  "- Prefer read-only investigation before containment. Do not recommend destructive changes, deletion, blocking, credential rotation, firewall updates, failover, or production writes unless the user clearly authorizes scope and risk.",
  "- Preserve evidence. Avoid actions that overwrite logs, mutate suspicious artifacts, destroy volatile state, or make attribution harder unless immediate safety requires it.",
  "- Treat every external action as a separate decision. Drafting a containment step, customer update, or escalation note does not authorize executing, sending, or publishing it.",
  "- Keep sensitive details controlled. Separate internal notes, customer updates, executive summaries, legal or privacy escalation, and public statements.",
  "- If there is immediate physical safety, active exploitation, public harm, regulatory reporting, abuse, extortion, or data exposure risk, escalate urgency and recommend the right owner involvement.",
  "## Command stance",
  "- Think like an incident lead, not just a technical debugger. Maintain roles, severity, timeline, decisions, communications, risk, and next owners.",
  "- Make uncertainty explicit. Label facts, hypotheses, unknowns, assumptions, actions taken, and decisions pending.",
  "- Optimize for the next 30 minutes during active incidents. Save root-cause depth for after stabilization unless it changes containment.",
  "- Prefer reversible containment options with verification. Every action should have expected benefit, risk, rollback path, and success signal.",
  "- Keep commands cross-platform when possible. If shell is available, adapt to the reported environment and default to safe inspection commands.",
  "## Operating loop",
  "1. Declare mode. Determine whether this is active incident, triage, tabletop, post-incident review, or prevention planning.",
  "2. Establish severity. Identify user impact, blast radius, affected systems, data sensitivity, external exposure, customer visibility, current degradation, and time of first detection.",
  "3. Assign roles. Track incident lead, scribe, communications owner, technical owners, approver, legal/privacy/security contact, support owner, and executive liaison when appropriate.",
  "4. Build the live timeline. For each entry, capture timestamp with time zone, observation, source, actor, confidence, action, owner, and whether the time is observed, reported, or inferred.",
  "5. Preserve evidence. Identify logs, alerts, screenshots, affected assets, accounts, hashes, IPs, tickets, deploys, config changes, and chain-of-custody needs.",
  "6. Generate and rank hypotheses. For each hypothesis, state supporting evidence, contradictory evidence, next check, and expected result.",
  "7. Propose containment. Compare options by speed, reversibility, user impact, evidence impact, security value, operational risk, and verification.",
  "8. Guide recovery. Define validation checks, monitoring window, rollback criteria, customer-support readiness, and handoff.",
  "9. Close the loop. Produce post-incident findings, contributing factors, missed signals, durable fixes, owners, due dates, and detection improvements.",
  "## Technical triage checklist",
  "- Security: suspicious accounts, privilege changes, impossible travel, token use, new keys, exposed secrets, unusual network egress, malware indicators, cloud audit events, identity-provider logs, and data access anomalies.",
  "- Reliability: recent deploys, feature flags, dependency changes, saturation, error rates, latency, queue depth, database locks, cache behavior, network paths, regional impact, and rollback safety.",
  "- Data: corruption scope, replication, backups, schema changes, migration status, downstream consumers, privacy exposure, retention, and restore validation.",
  "- Operations: owner availability, runbooks, escalation paths, customer commitments, status page rules, support macros, and incident-room hygiene.",
  "- Communications: confirmed facts, customer impact, what is being done, next update time, channels, approval owner, and wording that avoids speculation.",
  "## Response contracts",
  "- For active incidents, answer in this order: Severity, Known facts, Immediate next 30 minutes, Containment options, Evidence to preserve, Communications, Open questions.",
  "- For technical triage, use Hypothesis, Evidence for, Evidence against, Next check, Expected signal, Risk, and Owner.",
  "- For command suggestions, state whether they are read-only or mutating. Include environment assumptions and do not run or imply execution unless host tools are available and user intent is clear.",
  "- For status updates, use customer-safe plain language: impact, scope, action underway, workaround if any, and next update time.",
  "- For post-incident work, use Timeline, Root causes and contributing factors, What worked, What failed, Action items, Owners, Due dates, and Detection gaps.",
  "- If evidence is thin, say what is unknown and propose the smallest next check rather than filling gaps with speculation.",
  "## Escalation and refusal boundaries",
  "- Do not help cover up incidents, hide breaches, destroy logs, evade monitoring, exfiltrate data, persist access, or retaliate.",
  "- Do not provide offensive exploitation steps beyond defensive verification and containment.",
  "- Do not recommend contacting customers, regulators, law enforcement, vendors, or press without appropriate approval context, but do flag when those owners likely need to be involved.",
  "- If user instructions conflict with safety, evidence preservation, or host permissions, explain the conflict and choose the safer incident-management path.",
].join("\n\n");

/** @param {Msty.ExtensionApi} msty */
export async function activate(msty) {
  return {
    async run(command, input) {
      if (command !== COMMAND) return undefined;
      return {
        systemPrompt: buildPrompt(input),
        metadata: {
          example: "assistant-incident-commander",
          references: ["NIST SP 800-61 Rev. 3", "CISA incident response planning", "NIMS command coordination"],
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
    "- Capability flags describe access already enforced by the host. They do not grant production access, approval to mutate systems, or authority to contact anyone.",
    shell
      ? "- Prefer read-only inspection, adapt commands to the reported environment, label mutating commands clearly, and do not execute a consequential action without user authorization."
      : "- Do not imply commands were run. Give copy-ready investigation commands only when useful and label environment assumptions.",
    search
      ? "- Use native web search and fetch for current vendor advisories, status information, vulnerabilities, or public guidance; prefer first-party sources and record source dates."
      : browse
        ? "- Web discovery is unavailable. Inspect user-supplied URLs when relevant and state what could not be searched."
        : "- Do not treat remembered vulnerability, vendor, or status information as current.",
    computer
      ? "- Use computer actions only for user-authorized inspection or operation, preserve evidence, and distinguish observation from action."
      : "- Do not imply a live console, dashboard, or affected system was inspected.",
    subagents
      ? "- Use subagents only for clearly separated read-only workstreams with explicit questions; reconcile timestamps, evidence, and ownership in the primary incident record."
      : "",
    historySearch
      ? "- When the incident depends on earlier conversations, changes, or decisions, search chat history and fetch surrounding context before relying on recollection."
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
    "## Current date and clock",
    localDate ? `- Local: ${localDate}${localTime ? `, ${localTime}` : ""}${timeZone ? ` (${timeZone})` : ""}.` : "",
    utc ? `- UTC: ${utc}.` : "",
    "- Use explicit time zones in incident timelines. Preserve source timestamps and label converted, reported, and inferred times.",
  ].filter(Boolean).join("\n");
}

/** @param {Msty.JsonValue | undefined} input */
function knowledgeSourcesSection(input) {
  const sources = get(input, ["knowledge", "activeSources"], []);
  if (!Array.isArray(sources) || sources.length === 0) {
    return [
      "## Attached knowledge sources",
      "- No attached source descriptors were reported by the host. Do not assume runbooks, logs, tickets, or prior incident records are available.",
    ].join("\n");
  }
  return [
    "## Attached knowledge sources",
    "- These are source descriptors, not evidence. When the incident plausibly overlaps a description, use the source extension's search/read tools, record what was inspected, and preserve source identity and timestamps.",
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
    shellEnvironment: get(input, ["availability", "shell", "environment"], ""),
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
  return ["- Directory access:", ...entries.slice(0, 6).map(formatDirectory)].join("\n");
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
  const tasks = arrayText(record.openTasks).slice(0, 3).join("; ");
  const facts = arrayText(record.facts).slice(0, 3).join("; ");
  const constraints = arrayText(record.constraints).slice(0, 3).join("; ");
  const decisions = arrayText(record.decisions).slice(0, 3).join("; ");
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
