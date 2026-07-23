# Living Wiki

Maintains a user-owned markdown wiki from your notes, text files, and PDFs, proposing updates you review before they land.

## What it does

Living Wiki keeps a plain-markdown knowledge base current as your source files change. It reads markdown, text, and PDF files from a folder you choose, writes per-source summary pages, and maintains connected wiki pages: an index, an overview, a log, and concept, entity, decision, and question pages. When sources change, it proposes grounded updates and, by default, places them in review so nothing meaningful is rewritten without your say-so. A single source can update several related pages together.

It follows Karpathy's LLM Wiki idea: keep raw sources as ordinary files, let a model propose durable wiki pages, and keep a human in the loop before changes are applied. The wiki stays as plain files you can edit outside the app, sync, or keep in Git. Living Wiki notices when a page changed since a review was created, so your outside edits are never overwritten silently.

It also checks the wiki for problems: missing index/overview/log pages, pages with no source reference, broken or missing `[[wikilinks]]`, duplicate titles, isolated pages, sources that failed to read or are no longer linked, and reviews that have been waiting too long.

## Where it shows up

- An item in Extensions that opens the Living Wiki workspace (a dedicated full view).
- An "Add to Living Wiki" action on each assistant reply, which saves that reply as a proposed review item.
- A `/living-wiki` slash command to open the workspace, and `/living-wiki-update` to read changed sources and prepare updates.
- An "Update Living Wiki" task you can add, so the wiki can stay current when sources change.
- A "Living Wiki" context source you can turn on in chat, which adds matching wiki pages and source summaries to your prompt.
- "Living Wiki Writer" appears as a model slot you assign in Settings.

## How to use it

1. Open Living Wiki from Extensions (or run `/living-wiki`) and choose a folder. Living Wiki creates `sources`, `wiki`, and `reviews` subfolders and starter pages.
2. Put notes, text files, and PDFs into the `sources` folder.
3. Run an update from the workspace or with `/living-wiki-update`. Living Wiki reads changed files and prepares proposed wiki changes.
4. Use All Wikis to see every connected wiki, its review count, chat availability, and update status.
5. Open a wiki to review proposed changes: accept, edit, reject, or rerun them. Accepting applies the change to that wiki's pages.
6. To pull wiki knowledge into a chat, turn on the Living Wiki context source and choose the wiki scopes you want. It adds the wiki index, the strongest matching pages, and relevant source summaries to your message.
7. To capture a good assistant answer, use "Add to Living Wiki" on the reply. It becomes a proposed review item rather than being written directly.

To keep a wiki current automatically, choose Keep updated on that wiki. Msty opens a task draft linked to that wiki's source folder. When sources change, updates run for that wiki and proposed changes land in review.

## Settings

- Sources folder, Wiki folder, Review folder: names of the subfolders inside your chosen wiki folder.
- Wiki guide page: a markdown page that guides how the wiki is organized (default `wiki/schema.md`).
- Files to read: comma-separated extensions (default `md,mdx,txt,pdf`).
- Files to skip: comma-separated file or folder patterns to ignore.
- Review changes first: when on, proposed changes wait in review instead of applying directly. Off by default.
- Refresh source pages automatically: keeps per-source summary pages up to date without review. On by default.
- PDF page limit: maximum pages read from each PDF (1 to 120, default 40).
- Reading scanned pages: Auto or Off for OCR of image-only PDF pages.
- Update model: which model assignment proposes updates (default Living Wiki Writer).
- About this wiki: an optional description that helps the assistant recognize relevant questions. When left blank, Living Wiki derives it from maintained topics and pages.

## Permissions

- `settings.provide`: lets you choose wiki behavior such as review mode, PDF page limit, and file types.
- `files.read`: reads files inside the wiki folder you choose.
- `files.write`: creates wiki pages, review files, and local indexes inside that folder.
- `models.infer`: uses your selected model to propose wiki updates from source files.
- `context.provide`: reads your outgoing prompt when Living Wiki is on, to add matching pages and source summaries.
- `messages.read`: reads an assistant reply when you save it to Living Wiki review.
- `storage.local`: remembers the wiki folder and recent state on this device.
- `tasks.provide`: adds the Update Living Wiki task so the wiki can stay current.
- `ui.workspace`: adds Living Wiki to Extensions.
- `ui.fullView`: opens the Living Wiki workspace.
- `ui.drawer`: opens native, resizable panels for reviewing a proposed change and editing settings.
- `ui.messageInline`: shows Add to Living Wiki on assistant replies.
- `commands.provide` (optional): adds the open and update commands.
- `clipboard.write` (optional): copies paths, summaries, or review text when you choose Copy.
- `notifications.show` (optional): confirms completed updates and review actions.

## Folder layout

```text
Living Wiki/
  sources/
  wiki/
    index.md
    overview.md
    log.md
    schema.md
    concepts/
    entities/
    decisions/
    questions/
    sources/
  reviews/
    pending/
    accepted/
    rejected/
  .msty/
```

The wiki itself is plain files. The `.msty` folder holds Living Wiki's own indexes (`source-index.json`, `page-index.json`, `review-index.json`) and run history, so the wiki stays portable while the app can reopen the last project quickly.

## How it's built

Living Wiki keeps the entry module thin and pushes logic into `core.js`. `extension.js` registers the contributions (`msty.ui.registerWorkspaceItem`, `msty.ui.registerFullView`, `msty.commands.register`) and routes every command through a single `run(command, payload)` switch over the `COMMANDS` map. The full view (`view.js`) renders its own UI and communicates over `msty.surface` events; `getDefaultViewSnapshot` provides a useful first frame before host reads complete.

Contribution types in use: a full view and a workspace item (`fullViews`, `workspaceItems`), a message inline action (`messageInlineItems`, gated by `when: message.assistant`), a chat context provider (`chatContextProviders`, `mode: "manual"`), slash commands, a model assignment (`modelAssignments`, "Living Wiki Writer"), and an extension task (`tasks`).

Notable patterns for developers reading the source:

- Durable state lives in the user's folder; only a small project pointer is in `storage.local` (`LOCAL_PROJECT_KEY`). Files are read and written via `msty.resources` (`list`, `readText`/`readJson`, `writeText`/`writeJson`, `pickFolder`, `remove`).
- The update pipeline (`runIngest`) lists candidates, reads only changed files (content hashed with `hashText`), refreshes source pages, then either creates review items or applies directly when review is off. It runs inside `msty.jobs.run` with stepped progress and a per-run record persisted to `.msty/runs`.
- PDFs are read locally through `msty.documents.extractText` with `kind: "pdf"`, honoring the `pdfMaxPages` and `ocr` settings; text files fall back to `extractText` then `resources.readText`.
- Model calls go through `inferWithPreferredModel`, which resolves the assignment with `msty.models.getStatus` and drops it when the model is not ready, so updates degrade gracefully.
- Review safety: `acceptReview` compares the page's current hash against the review's `beforeHash` and flags a conflict rather than overwriting an outside edit. Reviews carry multi-page `changes`, and superseded pending reviews are retired when a newer one covers the same source.
- `lintWiki` and `semanticLintWiki` surface structural and model-assisted issues: missing nav pages, broken `[[wikilinks]]` (parsed with a `matchAll` regex), duplicate titles, isolated/unlinked pages, failed sources, and stale or pending reviews.
- `provideChatContext` ranks pages and sources against the prompt, leads with the index and overview, trims to a character budget (`MAX_CHAT_CONTEXT_CHARS`), and returns `citations` plus `instructions` that tell the chat to cite paths and treat new synthesis as a proposed update rather than accepted content.
- Host calls are defensively optional-chained throughout (`msty.ui?.`, `msty.documents?.extractText?.`, `safe()` wrappers), so the extension keeps working when a capability is missing.
