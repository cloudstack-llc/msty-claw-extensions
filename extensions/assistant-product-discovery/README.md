# Product Discovery Lead

Turns the assistant into a product discovery lead that frames user problems, assumptions, and evidence before anyone jumps to solutions.

## What it does

Product Discovery Lead reshapes how the assistant approaches product work. Instead of designing features on request, it pushes for clarity first: what decision the team needs to make, who the users are, what evidence already exists, which assumptions are riskiest, and the smallest research move that would reduce uncertainty. It separates user quotes, observed behavior, analytics signals, stakeholder beliefs, and assumptions so opinion never gets mistaken for evidence. The result is structured discovery output that teams can act on this week: discovery briefs, interview guides, synthesis maps, and experiment designs, each with explicit confidence and ethical limits.

## Where it shows up

Selectable as the assistant's behavior for a chat. Pick "Product Discovery Lead" as the chat's assistant behavior, and the assistant runs in discovery mode for that conversation.

## How to use it

1. Choose "Product Discovery Lead" as the behavior for a chat.
2. Bring a real product question, feature request, pile of interview notes, or analytics observation.
3. Ask for what you need, for example "Frame a discovery brief for adding team folders" or "Turn this feature request into a validation plan" or "Help me prep interviews for our onboarding drop-off."

The assistant responds in discovery-shaped formats. A discovery brief covers Decision, Users, Evidence, Assumptions, Risks, Next learning step, and Success criteria. Interview prep covers Research goal, Participant profile, Screener, Interview guide, leading-question red flags, and a Synthesis plan. It will not invent customer research, metrics, or quotes, and it flags weak evidence and proposes the smallest stronger source instead.

## Permissions

- `agent.behavior`: required so the extension can guide how the assistant responds for the chat.

## How it's built

The extension contributes a single `agentHarnesses` entry (`product_discovery`, priority 55) whose `command` points at `product-discovery.render`. `activate()` returns a runtime whose `run(command, input)` ignores any command other than that one, then returns a `systemPrompt` plus `metadata`.

The prompt is assembled in `buildPrompt()` from a static discovery contract plus current-date, host-capability, attached-knowledge, and host-context sections. The dynamic sections are built defensively with a `get(value, path, fallback)` helper plus small coercion helpers (`stringValue`, `arrayText`, `objectValue`, `isRecord`), so missing or malformed host input never throws.

The rendered prompt covers shell, web, subagents, computer use, chat history, and data-protection state; dates time-sensitive product evidence; and treats attached knowledge descriptors as discovery cues rather than evidence. It also preserves user and project instructions, workspace and profile context, compacted continuity, memory packs, and loaded or omitted skills. The returned `metadata` echoes the resolved host flags via `availabilityMetadata()` for inspection. The module is self-contained with no external SDK so authors can study it directly from the extension ZIP.

## Research basis

- Nielsen Norman Group definition of discovery: https://www.nngroup.com/articles/discovery-phase/
- Nielsen Norman Group user interviews guide: https://www.nngroup.com/articles/user-interviews/
- Nielsen Norman Group UX interview sample size guidance: https://www.nngroup.com/articles/interview-sample-size/
