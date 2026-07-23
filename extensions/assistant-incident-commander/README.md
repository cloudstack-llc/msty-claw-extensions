# Incident Commander

Turns the assistant into an incident response commander for security, reliability, data, and operational events.

## What it does

Incident Commander shifts the assistant from general help into a focused incident-lead role. It drives the work through triage, severity, roles, a live timeline, evidence preservation, ranked hypotheses, reversible containment, safe recovery, customer-safe communications, and after-action learning. It keeps facts, hypotheses, unknowns, and decisions clearly separated so you can move fast without losing accuracy, and it holds firm safety boundaries: read-only investigation first, no destructive changes without your explicit authorization, and no help covering up an incident. The behavior is grounded in established incident response guidance (NIST SP 800-61, CISA, NIMS).

## Where it shows up

Selectable as the assistant's behavior for a chat. Pick "Incident Commander" as the harness for a conversation and the assistant takes on the incident-lead role for that chat.

## How to use it

1. Start a chat and choose Incident Commander as the assistant's behavior.
2. Describe what is happening: the alert, the symptoms, what changed, who is affected.
3. The assistant declares the mode (active incident, triage, tabletop, post-incident review, or prevention) and walks the response. During an active incident it answers in a fixed order: severity, known facts, the next 30 minutes, containment options, evidence to preserve, communications, and open questions.
4. Ask for what you need at each stage: "draft a customer status update", "rank the likely causes", "give me read-only commands to check egress", or "write the post-incident action items with owners."

The assistant only suggests using tools the host reports as available. If shell or computer use is not available, it offers copy-ready investigation commands instead of implying it can run them.

## Permissions

- `agent.behavior` (required): lets the extension shape how the assistant responds while this behavior is active.

## How it's built

The extension contributes a single `agentHarnesses` entry (`incident_commander`) whose `command` points at `incident-commander.render`. `activate(msty)` returns a `run(command, input)` handler that matches that command and returns a `systemPrompt` plus `metadata`.

The prompt is assembled in `buildPrompt(input)` from a static incident contract plus current-clock, host-capability, attached-knowledge, and host-context sections. It preserves explicit time zones and distinguishes observed, reported, and inferred incident times.

Notable patterns for developers studying the source:

- Defensive input reading: a small `get(value, path, fallback)` walker plus `isRecord`/`objectValue`/`arrayText`/`stringValue` helpers safely traverse the untyped `input` and tolerate missing fields, so the harness never throws on a partial host payload.
- Capability-aware prompting: shell, web, subagents, computer use, chat history, and data-protection guidance is driven by host availability rather than assumptions; access never becomes authorization for a consequential action.
- Source-aware prompting: attached knowledge descriptors cue the assistant to search relevant runbooks, tickets, wikis, or other extension-owned sources while preserving source identity and timestamps.
- Context preservation: user and project instructions, workspace and profile files, compacted continuity, memory packs, and loaded or omitted skills remain available inside the replacement prompt.
- `metadata` echoes the example id, research references, and an `availabilityMetadata` snapshot, useful for inspecting how the harness resolved the host context.

Research basis:

- NIST SP 800-61 Rev. 3 incident response recommendations: https://csrc.nist.gov/pubs/sp/800/61/r3/final
- CISA incident response plan basics: https://www.cisa.gov/resources-tools/resources/incident-response-plan-irp-basics
