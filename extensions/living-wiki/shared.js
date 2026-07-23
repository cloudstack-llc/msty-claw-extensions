// @ts-check
/// <reference path="../msty-extension-api.d.ts" />

// Pure helpers shared by the Living Wiki full view (view.js) and its native
// drawer entry (drawer.js): icons, the safe markdown renderer, the diff engine,
// and the formatting/normalization helpers. Nothing in here touches the DOM
// beyond building HTML strings, so both surfaces stay in sync.

// -- Pure helpers (module scope) -------------------------------------------

export const ICONS = {
  book: '<path d="M12 6c-1.6-1-4.2-1.6-6.2-1.6-1 0-2 .1-2.8.4v13c.8-.3 1.8-.4 2.8-.4 2 0 4.6.6 6.2 1.6"/><path d="M12 6c1.6-1 4.2-1.6 6.2-1.6 1 0 2 .1 2.8.4v13c-.8-.3-1.8-.4-2.8-.4-2 0-4.6.6-6.2 1.6"/><path d="M12 6v13"/>',
  sync: '<path d="M4.5 9a7.5 7.5 0 0 1 13-2.7L20 9"/><path d="M20 4v5h-5"/><path d="M19.5 15a7.5 7.5 0 0 1-13 2.7L4 15"/><path d="M4 20v-5h5"/>',
  refresh: '<path d="M4.5 9a7.5 7.5 0 0 1 13-2.7L20 9"/><path d="M20 4v5h-5"/><path d="M19.5 15a7.5 7.5 0 0 1-13 2.7L4 15"/><path d="M4 20v-5h5"/>',
  pause: '<path d="M8 5v14"/><path d="M16 5v14"/>',
  play: '<path d="m8 5 11 7-11 7z"/>',
  gear: '<path d="M10.3 4.3c.4-1.8 2.9-1.8 3.4 0a1.7 1.7 0 0 0 2.6 1.1c1.5-.9 3.3.8 2.4 2.4a1.7 1.7 0 0 0 1.1 2.6c1.8.4 1.8 2.9 0 3.4a1.7 1.7 0 0 0-1.1 2.6c.9 1.5-.8 3.3-2.4 2.4a1.7 1.7 0 0 0-2.6 1.1c-.4 1.8-2.9 1.8-3.4 0a1.7 1.7 0 0 0-2.6-1.1c-1.5.9-3.3-.8-2.4-2.4a1.7 1.7 0 0 0-1.1-2.6c-1.8-.4-1.8-2.9 0-3.4a1.7 1.7 0 0 0 1.1-2.6c-.9-1.5.8-3.3 2.4-2.4a1.7 1.7 0 0 0 2.6-1.1z"/><circle cx="12" cy="12" r="3"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  pencil: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  "chevron-down": '<path d="m6 9 6 6 6-6"/>',
  "chevron-right": '<path d="m9 6 6 6-6 6"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  filter: '<path d="M4 5h16"/><path d="M7 12h10"/><path d="M10 19h4"/>',
  alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h16.9a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  "check-circle": '<circle cx="12" cy="12" r="9"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h3.5l2 2H19a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  external: '<path d="M14 3h7v7"/><path d="M10 14 21 3"/><path d="M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v3"/><path d="M12 19v3"/><path d="M2 12h3"/><path d="M19 12h3"/>',
  move: '<path d="M12 2v20"/><path d="m15 5-3-3-3 3"/><path d="m15 19-3 3-3-3"/><path d="M2 12h20"/><path d="m5 9-3 3 3 3"/><path d="m19 9 3 3-3 3"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v1"/>',
  file: '<path d="M14 3v4a1 1 0 0 0 1 1h4"/><path d="M5 3h9l5 5v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/>',
  "file-text": '<path d="M14 3v4a1 1 0 0 0 1 1h4"/><path d="M5 3h9l5 5v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M8 13h6"/><path d="M8 17h4"/>',
  "file-pdf": '<path d="M14 3v4a1 1 0 0 0 1 1h4"/><path d="M5 3h9l5 5v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M8.5 13.5h1a1.2 1.2 0 0 1 0 2.4h-1zV18m4-4.5V18m0-2.2h1.6M8.5 13.5"/>',
  "folder-open": '<path d="M6 17h12.4a2 2 0 0 0 1.9-1.4l1.2-4A2 2 0 0 0 19.6 9H8.5a2 2 0 0 0-1.9 1.4L5 16.2V6a2 2 0 0 1 2-2h3.5l2 2H17a2 2 0 0 1 2 2v1"/>',
  "arrow-right": '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
  spark: '<path d="M12 4.5c.4 2.7 1.8 4.1 4.5 4.5-2.7.4-4.1 1.8-4.5 4.5-.4-2.7-1.8-4.1-4.5-4.5 2.7-.4 4.1-1.8 4.5-4.5z"/><path d="M18 14.5c.2 1.3.9 2 2.2 2.2-1.3.2-2 .9-2.2 2.2-.2-1.3-.9-2-2.2-2.2 1.3-.2 2-.9 2.2-2.2z"/>',
  shield: '<path d="M12 3 5 6v5c0 4.2 2.8 7.6 7 9 4.2-1.4 7-4.8 7-9V6z"/><path d="m9.5 12 1.8 1.8L15 10"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
  "eye-off": '<path d="m2 2 20 20"/><path d="M6.7 6.7C3.8 8.5 2 12 2 12s3.5 7 10 7c1.7 0 3.2-.4 4.5-1.1"/><path d="M19.3 17.3C21 15.5 22 12 22 12s-3.5-7-10-7c-1.1 0-2.2.2-3.2.5"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  code: '<path d="m16 18 6-6-6-6"/><path d="m8 6-6 6 6 6"/>',
  bars: '<path d="M3 6h18"/><path d="M3 12h18"/><path d="M3 18h18"/>',
  "more-vertical": '<circle cx="12" cy="5" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="12" cy="19" r="1.2"/>',
  columns: '<rect x="3" y="4" width="7" height="16" rx="1.5"/><rect x="14" y="4" width="7" height="16" rx="1.5"/>',
  "plus-circle": '<circle cx="12" cy="12" r="9"/><path d="M12 8v8"/><path d="M8 12h8"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  concept: '<circle cx="12" cy="12" r="2.4"/><circle cx="5" cy="6" r="1.8"/><circle cx="19" cy="6" r="1.8"/><circle cx="6" cy="19" r="1.8"/><path d="M10 10.5 6.6 7.4M14 10.5l3.2-3M11 14l-4 4"/>',
  entity: '<circle cx="12" cy="8" r="3.2"/><path d="M5 20a7 7 0 0 1 14 0"/>',
  decision: '<path d="M12 3v4"/><path d="M5 7h14l-2 5H7z"/><path d="M9 12v3a3 3 0 0 0 6 0v-3"/><path d="M9 21h6"/>',
  question: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 0 1 4.5 1.5c0 1.7-2 2-2 3.5"/><path d="M12 18h.01"/>',
  index: '<path d="M5 4h14M5 9h14M5 14h9M5 19h9"/>',
  log: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  overview: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  seed: '<path d="M12 21c0-4 0-7 3-9"/><path d="M12 21c0-5-2-8-5-9"/><path d="M12 13c0-2.5 1.5-4 3.5-4.5C15 6.5 13.5 5 12 5s-3 1.5-3.5 3.5C10.5 9 12 10.5 12 13z"/><path d="M12 21v-4"/>',
  sprout: '<path d="M12 21v-9"/><path d="M12 12c0-3 2-5 5-5-.2 3-2 5-5 5z"/><path d="M12 14c0-3-2-5-5-5 .2 3 2 5 5 5z"/><path d="M7 21h10"/>',
  network: '<circle cx="12" cy="5" r="2"/><circle cx="5" cy="18" r="2"/><circle cx="19" cy="18" r="2"/><path d="M12 7v3.5M12 10.5 6.5 16M12 10.5 17.5 16"/>',
  leaf: '<path d="M11 20A7 7 0 0 1 4 13c0-5 5-9 13-9 0 7-4 12-9 12-2 0-3.5-1-3.5-1"/><path d="M9 16c2-3 5-5 8-6"/>',
  route: '<circle cx="6" cy="6" r="2.4"/><circle cx="18" cy="18" r="2.4"/><path d="M8.4 6H14a3 3 0 0 1 0 6H9a3 3 0 0 0 0 6h6.6"/>',
};

export function icon(name) {
  const paths = ICONS[name] || ICONS.file;
  return `<svg class="lw-ic" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

export function chip(label, kind) {
  const lead =
    kind === "new"
      ? icon("plus-circle")
      : kind === "update"
        ? icon("edit")
        : kind === "page"
          ? icon("file")
          : kind === "file"
            ? icon("file-text")
            : "";
  const cls = kind === "new" ? " lw-chip--new" : kind === "update" ? " lw-chip--update" : "";
  return `<span class="lw-chip${cls}">${lead}${escapeHtml(String(label))}</span>`;
}

export function pill(label) {
  return `<span class="lw-pill">${escapeHtml(String(label))}</span>`;
}

export function confidencePill(confidence) {
  const level = (confidence || "medium").toLowerCase();
  const tone = level === "high" ? "ok" : level === "low" ? "warn" : "muted";
  const label = level.charAt(0).toUpperCase() + level.slice(1);
  return `<span class="lw-conf lw-conf--${tone}" title="Model confidence: ${escapeHtml(level)}"><span class="lw-conf__dot"></span>${escapeHtml(label)}</span>`;
}

export function statusPill(status) {
  const tone = status === "failed" ? "danger" : status === "needs_update" ? "warning" : status === "ignored" ? "warning" : "success";
  return `<span class="lw-pill lw-pill--${tone}">${escapeHtml(statusLabel(status))}</span>`;
}

export function toneIconName(tone) {
  if (tone === "warning") return "alert";
  if (tone === "danger" || tone === "error") return "alert";
  if (tone === "success") return "check-circle";
  return "info";
}

export function runTone(status) {
  if (status === "failed") return "danger";
  if (status === "needs_review") return "warning";
  if (status === "running") return "info";
  if (status === "rejected") return "info";
  return "success";
}

export function pageTypeIcon(type) {
  return (
    {
      concept: "concept",
      decision: "decision",
      entity: "entity",
      index: "index",
      log: "log",
      overview: "overview",
      question: "question",
      source: "file-text",
    }[type] || "file"
  );
}

export function sourceTypeIcon(kind) {
  if (kind === "pdf") return "file-pdf";
  return "file-text";
}

export function reviewKind(review, changes) {
  if (review.conflict) return "conflict";
  if (changes.length > 1) return "set";
  if (changes.some((c) => !c.beforeMarkdown)) return "new";
  return "update";
}

export function reviewKindIcon(kind) {
  return { new: "plus-circle", update: "edit", set: "spark", conflict: "alert" }[kind] || "spark";
}

export function baseName(value) {
  const parts = String(value || "").replace(/\\/g, "/").split("/").filter(Boolean);
  return parts[parts.length - 1] || String(value || "");
}

export function joinList(value) {
  return Array.isArray(value) ? value.join(", ") : value || "";
}

export function sliderReadout(value) {
  const number = Number(value) || 40;
  return `${number} page${number === 1 ? "" : "s"}`;
}

export function reviewChangeSummary(changes) {
  const list = Array.isArray(changes) ? changes : [];
  const created = list.filter((change) => !change.beforeMarkdown).length;
  const updated = list.length - created;
  const parts = [];
  if (created) parts.push(`${created} new page${created === 1 ? "" : "s"}`);
  if (updated) parts.push(`${updated} updated page${updated === 1 ? "" : "s"}`);
  return parts.length ? parts.join(", ") : "Review this proposed wiki change.";
}

export function reviewChanges(review) {
  const changes = Array.isArray(review?.changes) ? review.changes : [];
  if (changes.length) {
    return changes
      .map((change) => ({
        type: change.type || "page_update",
        path: normalizePagePath(change.path || change.pagePath),
        title: text(change.title, titleFromPath(change.path || change.pagePath)),
        reason: text(change.reason, ""),
        beforeMarkdown: change.beforeMarkdown || "",
        proposedMarkdown: change.proposedMarkdown || "",
        sourceRefs: Array.isArray(change.sourceRefs) ? change.sourceRefs : [],
        confidence: change.confidence || review.confidence || "medium",
        conflict: change.conflict === true,
      }))
      .filter((change) => change.path && change.proposedMarkdown);
  }
  const path = normalizePagePath(review?.pagePath);
  return path && review?.proposedMarkdown
    ? [
        {
          type: review.type || "page_update",
          path,
          title: text(review.title, titleFromPath(path)),
          reason: text(review.reason, ""),
          beforeMarkdown: review.beforeMarkdown || "",
          proposedMarkdown: review.proposedMarkdown || "",
          sourceRefs: Array.isArray(review.sourceRefs) ? review.sourceRefs : [],
          confidence: review.confidence || "medium",
          conflict: review.conflict === true,
        },
      ]
    : [];
}

export function reviewChangeByPath(review, path) {
  const changes = reviewChanges(review);
  const cleanPath = normalizePagePath(path);
  const match = changes.find((change) => change.path === cleanPath);
  if (match) return match;
  // Only fall back to the first change when no path was requested (legacy
  // single-change reviews). A real path that doesn't match means we don't
  // silently edit the wrong page.
  if (!cleanPath) return changes[0] || null;
  return null;
}

export function viewLabel(view) {
  return { wikis: "All Wikis", review: "Review", wiki: "Wiki", activity: "Activity" }[view] || view;
}

export function pickLandingView(snapshot) {
  const pending = (snapshot.reviewIndex?.reviews || []).filter((r) => r.status === "pending");
  if (pending.length) return "review";
  const pages = snapshot.pageIndex?.pages || snapshot.pageEntries || [];
  if (pages && (Array.isArray(pages) ? pages.length : Object.keys(pages).length)) return "wiki";
  return "review";
}

export function normalizePagePath(value) {
  return String(value || "").replace(/\\/g, "/").replace(/^\/+/, "");
}

export function pageTypeFromPath(path) {
  const normalized = normalizePagePath(path).toLowerCase();
  const parts = normalized.split("/").filter(Boolean);
  if (normalized.endsWith("index.md")) return "index";
  if (normalized.endsWith("overview.md")) return "overview";
  if (normalized.endsWith("log.md")) return "log";
  if (parts.includes("sources")) return "source";
  if (parts.includes("questions")) return "question";
  if (parts.includes("decisions")) return "decision";
  if (parts.includes("entities")) return "entity";
  if (parts.includes("concepts")) return "concept";
  return "page";
}

export function pageTypeLabel(type) {
  return (
    {
      concept: "Concept",
      decision: "Decision",
      entity: "Entity",
      index: "Index",
      log: "Log",
      overview: "Overview",
      page: "Page",
      question: "Question",
      source: "Source",
    }[type] || "Page"
  );
}

export function titleFromPath(path) {
  const name = normalizePagePath(path).split("/").filter(Boolean).pop() || "Page";
  const withoutExtension = name.replace(/\.[^.]+$/, "");
  return (
    withoutExtension
      .split(/[-_]+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ") || "Page"
  );
}

export function pageDisplayTitle(page, relativePath) {
  const title = text(page?.title, "");
  if (title) return title;
  const fallback = titleFromPath(relativePath || page?.name || page?.path);
  if (fallback && fallback !== "Page") return fallback;
  return pageTypeLabel(page?.type || pageTypeFromPath(relativePath));
}

export function settingsFromProject(project) {
  const settings = project?.settings || {};
  return {
    sourceFolder: settings.sourceFolder || "sources",
    wikiFolder: settings.wikiFolder || "wiki",
    reviewFolder: settings.reviewFolder || "reviews",
    schemaPath: settings.schemaPath || `${settings.wikiFolder || "wiki"}/schema.md`,
    fileTypes: settings.fileTypes || ["md", "mdx", "txt", "pdf"],
    ignorePatterns: settings.ignorePatterns || [],
    pdfMaxPages: settings.pdfMaxPages || 40,
    ocr: settings.ocr || "auto",
    reviewBeforeApply: settings.reviewBeforeApply === true,
    autoApplySourcePages: settings.autoApplySourcePages !== false,
  };
}

export function normalizeViewSnapshot(value) {
  const candidate = value && typeof value === "object" && value.project ? value : value?.snapshot;
  return candidate && typeof candidate === "object" && candidate.project ? candidate : null;
}

export function normalizedSettingsDraftFrom(draft) {
  return {
    ...draft,
    pdfMaxPages: Number(draft.pdfMaxPages) || 40,
    reviewBeforeApply: draft.reviewBeforeApply === true,
    autoApplySourcePages: draft.autoApplySourcePages === true,
  };
}

export function statusLabel(status) {
  if (status === "failed") return "Could not read";
  if (status === "ignored") return "Missing";
  if (status === "needs_update") return "Needs update";
  return "Ready";
}

export function sourceTypeLabel(kind) {
  return (
    {
      markdown: "Markdown",
      md: "Markdown",
      mdx: "Markdown",
      text: "Text",
      txt: "Text",
      pdf: "PDF",
    }[kind] || "File"
  );
}

export function linkedPagesLabel(pages) {
  if (!pages.length) return "No linked pages";
  return `${pages.length} linked page${pages.length === 1 ? "" : "s"}`;
}

export function sourceWarningText(warnings) {
  if (!warnings.length) return "";
  if (warnings.length === 1) return warnings[0];
  return `${warnings[0]} (${warnings.length - 1} more)`;
}

export function runStatusLabel(status) {
  if (status === "needs_review") return "Needs review";
  if (status === "accepted") return "Accepted";
  if (status === "rejected") return "Rejected";
  if (status === "failed") return "Could not finish";
  if (status === "cancelled") return "Stopped";
  if (status === "paused") return "Paused";
  if (status === "pausing") return "Pausing";
  if (status === "running") return "Updating";
  return "Completed";
}

export function daysSince(value) {
  if (!value) return 0;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 0;
  return Math.floor((Date.now() - date.getTime()) / 86400000);
}

export function shortPath(path) {
  const parts = String(path || "").replace(/\\/g, "/").split("/").filter(Boolean);
  if (parts.length <= 3) return path || "No folder chosen";
  return `…/${parts.slice(-3).join("/")}`;
}

export function relativeTime(value) {
  if (!value) return "never";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "unknown";
  const seconds = Math.round((Date.now() - date.getTime()) / 1000);
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.round(hours / 24);
  if (days < 8) return `${days} day${days === 1 ? "" : "s"} ago`;
  return date.toLocaleDateString();
}

export function snippet(value, limit) {
  const textValue = String(value || "").trim();
  if (textValue.length <= limit) return textValue;
  return `${textValue.slice(0, limit - 1).trim()}…`;
}

export function text(value, fallback) {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

export function uniquePaths(values) {
  return Array.from(new Set((values || []).map((value) => normalizePagePath(value)).filter(Boolean)));
}

export function errorMessage(error) {
  const code = error && typeof error.code === "string" ? error.code : "";
  const message = error && typeof error.message === "string" ? error.message : String(error);
  if (code === "TIMEOUT" || /host call timed out/i.test(message)) {
    return "That took too long. Try again when you're ready.";
  }
  if (/forbidden path|allow-write-file|capability file/i.test(message)) {
    return "Msty couldn't use that folder. Choose a folder you can edit.";
  }
  return message;
}

export async function safe(callback, fallback) {
  try {
    return await callback();
  } catch {
    return fallback;
  }
}

export function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

// -- Page connection graph (pure, deterministic) --------------------------

// Resolve a [[wikilink]] target (which may be a title, slug, or partial path)
// to a concrete page id (here, the normalized relative path). Falls back to the
// first page whose title or path contains the link text, case-insensitively.
export function resolveLinkTarget(pages, rawTarget) {
  const target = String(rawTarget || "").trim();
  if (!target) return null;
  const needle = normalizePagePath(target).toLowerCase();
  const label = target.split("|")[0].trim().toLowerCase();
  for (const page of pages) {
    const id = normalizePagePath(page.relativePath || page.path).toLowerCase();
    if (id === needle || id.endsWith(`/${needle}`) || id === `${needle}.md`) return page.relativePath || page.path;
  }
  for (const page of pages) {
    const title = String(page.title || "").toLowerCase();
    if (title && (title === label || title === needle)) return page.relativePath || page.path;
  }
  for (const page of pages) {
    const id = normalizePagePath(page.relativePath || page.path).toLowerCase();
    const title = String(page.title || "").toLowerCase();
    if (id.includes(label) || (title && title.includes(label))) return page.relativePath || page.path;
  }
  return null;
}

// Build {nodes, edges} from pages and their outgoingLinks. Edges are
// de-duplicated and reversed-adjacency (incoming) is computed client-side so
// the graph is accurate even though page records carry empty incomingLinks.
export function buildPageGraph(pages) {
  const list = Array.isArray(pages) ? pages : [];
  const nodes = list.map((page) => {
    const relativePath = normalizePagePath(page.relativePath || page.path);
    return {
      id: relativePath,
      title: text(page.title, titleFromPath(relativePath)),
      type: page.type || pageTypeFromPath(relativePath),
      outgoing: Array.isArray(page.outgoingLinks) ? page.outgoingLinks : [],
    };
  });
  const ids = new Set(nodes.map((node) => node.id));
  const seen = new Set();
  const edges = [];
  for (const node of nodes) {
    for (const raw of node.outgoing) {
      const target = resolveLinkTarget(list, raw);
      if (!target || !ids.has(target) || target === node.id) continue;
      const key = `${node.id}->${target}`;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push({ from: node.id, to: target });
    }
  }
  return { nodes, edges };
}

const GRAPH_TYPE_ANCHORS = {
  index: [0.5, 0.44],
  overview: [0.5, 0.44],
  log: [0.36, 0.66],
  concept: [0.48, 0.5],
  entity: [0.31, 0.48],
  decision: [0.68, 0.52],
  question: [0.64, 0.32],
  source: [0.5, 0.75],
  page: [0.5, 0.5],
};

function graphHashUnit(value, salt = 0) {
  let hash = 2166136261 ^ salt;
  const textValue = String(value || "");
  for (let i = 0; i < textValue.length; i += 1) {
    hash ^= textValue.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 10000) / 10000;
}

function clampGraphUnit(value, min = 0.06, max = 0.94) {
  return Math.min(max, Math.max(min, value));
}

// Deterministic force layout. No randomness / no Date — the same input always
// yields the same node positions. Type anchors provide a readable first shape;
// link springs, collision, and hub gravity then turn it into an explorable map.
export function layoutGraph(graph) {
  const nodes = Array.isArray(graph?.nodes) ? graph.nodes : [];
  const edges = Array.isArray(graph?.edges) ? graph.edges : [];
  if (!nodes.length) return { nodes: [], edges, width: 1, height: 1 };

  const ids = new Map(nodes.map((node, index) => [node.id, index]));
  const degree = new Map(nodes.map((node) => [node.id, 0]));
  for (const edge of edges) {
    if (!ids.has(edge.from) || !ids.has(edge.to)) continue;
    degree.set(edge.from, (degree.get(edge.from) || 0) + 1);
    degree.set(edge.to, (degree.get(edge.to) || 0) + 1);
  }

  const placed = nodes
    .map((node, index) => {
      const anchor = GRAPH_TYPE_ANCHORS[node.type] || GRAPH_TYPE_ANCHORS.page;
      const angle = graphHashUnit(node.id, 11) * Math.PI * 2;
      const distance = 0.08 + graphHashUnit(node.id, 29) * 0.22;
      const deg = degree.get(node.id) || 0;
      return {
        ...node,
        degree: deg,
        x: clampGraphUnit(anchor[0] + Math.cos(angle) * distance),
        y: clampGraphUnit(anchor[1] + Math.sin(angle) * distance),
        vx: 0,
        vy: 0,
        order: index,
      };
    })
    .sort((a, b) => {
      const deg = b.degree - a.degree;
      return deg !== 0 ? deg : String(a.id).localeCompare(String(b.id));
    });
  const placedById = new Map(placed.map((node) => [node.id, node]));

  const count = placed.length;
  const iterations = count > 140 ? 92 : count > 80 ? 128 : 170;
  for (let step = 0; step < iterations; step += 1) {
    const alpha = 1 - step / iterations;
    for (let i = 0; i < count; i += 1) {
      const a = placed[i];
      for (let j = i + 1; j < count; j += 1) {
        const b = placed[j];
        let dx = a.x - b.x;
        let dy = a.y - b.y;
        let dist2 = dx * dx + dy * dy;
        if (dist2 < 0.0001) {
          const angle = graphHashUnit(`${a.id}:${b.id}`, 7) * Math.PI * 2;
          dx = Math.cos(angle) * 0.01;
          dy = Math.sin(angle) * 0.01;
          dist2 = dx * dx + dy * dy;
        }
        const dist = Math.sqrt(dist2);
        const minDistance = 0.06 + Math.min(0.055, (a.degree + b.degree) * 0.004);
        const repel = (0.0018 * alpha) / dist2;
        a.vx += (dx / dist) * repel;
        a.vy += (dy / dist) * repel;
        b.vx -= (dx / dist) * repel;
        b.vy -= (dy / dist) * repel;
        if (dist < minDistance) {
          const push = (minDistance - dist) * 0.035 * alpha;
          a.vx += (dx / dist) * push;
          a.vy += (dy / dist) * push;
          b.vx -= (dx / dist) * push;
          b.vy -= (dy / dist) * push;
        }
      }
    }

    for (const edge of edges) {
      const a = placedById.get(edge.from);
      const b = placedById.get(edge.to);
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.sqrt(dx * dx + dy * dy) || 0.001;
      const desired = 0.16 - Math.min(0.045, Math.max(a.degree, b.degree) * 0.004);
      const pull = (dist - desired) * 0.035 * alpha;
      a.vx += (dx / dist) * pull;
      a.vy += (dy / dist) * pull;
      b.vx -= (dx / dist) * pull;
      b.vy -= (dy / dist) * pull;
    }

    for (const node of placed) {
      const anchor = GRAPH_TYPE_ANCHORS[node.type] || GRAPH_TYPE_ANCHORS.page;
      const hubPull = 0.006 + Math.min(0.012, node.degree * 0.0015);
      node.vx += (0.5 - node.x) * hubPull * alpha;
      node.vy += (0.5 - node.y) * hubPull * alpha;
      node.vx += (anchor[0] - node.x) * 0.0035 * alpha;
      node.vy += (anchor[1] - node.y) * 0.0035 * alpha;
      node.x = clampGraphUnit(node.x + node.vx);
      node.y = clampGraphUnit(node.y + node.vy);
      node.vx *= 0.58;
      node.vy *= 0.58;
    }
  }

  let minX = 1;
  let minY = 1;
  let maxX = 0;
  let maxY = 0;
  for (const node of placed) {
    minX = Math.min(minX, node.x);
    minY = Math.min(minY, node.y);
    maxX = Math.max(maxX, node.x);
    maxY = Math.max(maxY, node.y);
  }
  const spanX = Math.max(0.01, maxX - minX);
  const spanY = Math.max(0.01, maxY - minY);
  const pad = 0.08;
  return {
    nodes: placed.map(({ vx, vy, order, ...node }) => ({
      ...node,
      x: pad + ((node.x - minX) / spanX) * (1 - pad * 2),
      y: pad + ((node.y - minY) / spanY) * (1 - pad * 2),
    })),
    edges,
    width: 1,
    height: 1,
  };
}

// -- Markdown renderer (safe, self-contained) ------------------------------

// Escapes first, then applies a strict whitelist of inline/block patterns.
// Output is safe to assign to innerHTML. Supports a practical subset of
// CommonMark suited to wiki pages: frontmatter, ATX headings, fenced code,
// blockquotes, ordered/unordered lists, hr, paragraphs, and inline bold,
// italic, inline code, links, and [[wikilinks]].
export function renderMarkdown(source) {
  const raw = String(source || "").replace(/\r\n?/g, "\n");
  const body = stripFrontmatter(raw);
  return renderMarkdownBlocks(body);
}

export function stripFrontmatter(source) {
  if (!source.startsWith("---\n")) return source;
  const end = source.indexOf("\n---", 4);
  if (end === -1) return source;
  return source.slice(end + 4).replace(/^\s*\n/, "");
}

export function renderMarkdownBlocks(source) {
  const lines = source.split("\n");
  const out = [];
  let i = 0;

  const flushParagraph = (buf) => {
    if (!buf.length) return;
    out.push(`<p>${renderInline(buf.join(" "))}</p>`);
  };

  let para = [];

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    const fence = line.match(/^```(.*)$/);
    if (fence) {
      flushParagraph(para);
      para = [];
      const lang = fence[1].trim();
      const code = [];
      i += 1;
      while (i < lines.length && !/^```/.test(lines[i])) {
        code.push(lines[i]);
        i += 1;
      }
      i += 1; // skip closing fence
      out.push(`<pre class="lw-prose__code"><code${lang ? ` data-lang="${escapeHtml(lang)}"` : ""}>${escapeHtml(code.join("\n"))}</code></pre>`);
      continue;
    }

    // ATX heading
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      flushParagraph(para);
      para = [];
      const level = heading[1].length;
      out.push(`<h${level}>${renderInline(heading[2])}</h${level}>`);
      i += 1;
      continue;
    }

    // Horizontal rule
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flushParagraph(para);
      para = [];
      out.push(`<hr />`);
      i += 1;
      continue;
    }

    // Blockquote
    if (/^\s*>\s?/.test(line)) {
      flushParagraph(para);
      para = [];
      const quote = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quote.push(lines[i].replace(/^\s*>\s?/, ""));
        i += 1;
      }
      out.push(`<blockquote>${renderMarkdownBlocks(quote.join("\n"))}</blockquote>`);
      continue;
    }

    // List
    if (/^\s*([-*+]|\d+\.)\s+/.test(line)) {
      flushParagraph(para);
      para = [];
      const items = [];
      let ordered = false;
      while (i < lines.length && /^\s*([-*+]|\d+\.)\s+/.test(lines[i])) {
        const m = lines[i].match(/^\s*([-*+]|\d+\.)\s+(.*)$/);
        if (/\d+\./.test(m[1])) ordered = true;
        items.push(m[2]);
        i += 1;
      }
      const tag = ordered ? "ol" : "ul";
      out.push(`<${tag}>${items.map((it) => `<li>${renderInline(it)}</li>`).join("")}</${tag}>`);
      continue;
    }

    // Blank line ends a paragraph
    if (line.trim() === "") {
      flushParagraph(para);
      para = [];
      i += 1;
      continue;
    }

    para.push(line.trim());
    i += 1;
  }
  flushParagraph(para);
  return out.join("\n");
}

export function renderInline(textValue) {
  // Pull out inline code, wikilinks, and links first (they protect their
  // contents from further parsing), then apply bold/italic. Protected
  // fragments are stashed behind a private-use sentinel that escapeHtml
  // leaves untouched and normal prose can never contain, so the final
  // restore cannot collide with real numbers in the text.
  const OPEN = "\uE000";
  const CLOSE = "\uE001";
  const tokens = [];
  const stash = (html) => { tokens.push(html); return OPEN + (tokens.length - 1) + CLOSE; };
  let working = escapeHtml(textValue);

  // [[wikilinks]] -> chip span
  working = working.replace(/\[\[([^\]\n]+?)\]\]/g, (whole, inner) => {
    const label = inner.split("|")[0].trim();
    return stash(`<span class="lw-wikilink" title="${escapeHtml(label)}">${escapeHtml(label)}</span>`);
  });

  // `inline code`
  working = working.replace(/`([^`\n]+)`/g, (whole, code) => stash(`<code class="lw-prose__icode">${code}</code>`));

  // [text](href)
  working = working.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (whole, label, href) =>
    stash(`<a href="${href}" rel="noopener noreferrer">${label}</a>`),
  );

  // **bold**
  working = working.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
  // *italic*
  working = working.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");

  // Restore protected tokens.
  return working.replace(/\uE000(\d+)\uE001/g, (whole, idx) => tokens[Number(idx)] || whole);
}

// -- Diff engine (line-level LCS + word highlight) -------------------------

export function lineDiff(beforeText, afterText) {
  const before = String(beforeText || "").split("\n");
  const after = String(afterText || "").split("\n");
  const table = lcsTable(before, after);
  const ops = [];
  let i = before.length;
  let j = after.length;
  while (i > 0 && j > 0) {
    if (before[i - 1] === after[j - 1]) {
      ops.unshift({ kind: "equal", text: before[i - 1] });
      i -= 1;
      j -= 1;
    } else if (table[i][j - 1] >= table[i - 1][j]) {
      ops.unshift({ kind: "add", text: after[j - 1] });
      j -= 1;
    } else {
      ops.unshift({ kind: "remove", text: before[i - 1] });
      i -= 1;
    }
  }
  while (j > 0) {
    ops.unshift({ kind: "add", text: after[j - 1] });
    j -= 1;
  }
  while (i > 0) {
    ops.unshift({ kind: "remove", text: before[i - 1] });
    i -= 1;
  }
  return ops;
}

export function lcsTable(a, b) {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const table = new Array(rows);
  for (let r = 0; r < rows; r += 1) {
    table[r] = new Array(cols).fill(0);
  }
  for (let r = 1; r < rows; r += 1) {
    for (let c = 1; c < cols; c += 1) {
      table[r][c] = a[r - 1] === b[c - 1] ? table[r - 1][c - 1] + 1 : Math.max(table[r - 1][c], table[r][c - 1]);
    }
  }
  return table;
}

// Group adjacent remove+add pairs so they render as a single changed hunk
// with inline word highlighting.
export function diffBlockHtml(ops) {
  const rows = [];
  let k = 0;
  while (k < ops.length) {
    const op = ops[k];
    if (op.kind === "equal") {
      rows.push(diffRow("equal", op.text));
      k += 1;
      continue;
    }
    // collect a run of removes then adds
    const removes = [];
    const adds = [];
    while (k < ops.length && ops[k].kind === "remove") {
      removes.push(ops[k].text);
      k += 1;
    }
    while (k < ops.length && ops[k].kind === "add") {
      adds.push(ops[k].text);
      k += 1;
    }
    const pairs = Math.max(removes.length, adds.length);
    for (let p = 0; p < pairs; p += 1) {
      const rem = removes[p];
      const add = adds[p];
      if (rem !== undefined && add !== undefined) {
        const { left, right } = wordDiff(rem, add);
        rows.push(diffRow("remove", left));
        rows.push(diffRow("add", right));
      } else if (rem !== undefined) {
        rows.push(diffRow("remove", escapeHtml(rem)));
      } else if (add !== undefined) {
        rows.push(diffRow("add", escapeHtml(add)));
      }
    }
  }
  return `<div class="lw-diff"><table class="lw-diff__table">${rows.join("")}</table></div>`;
}

export function diffRow(kind, content) {
  const marker = kind === "add" ? "+" : kind === "remove" ? "−" : " ";
  return `<tr class="lw-diff__row lw-diff__row--${kind}"><td class="lw-diff__gutter" aria-hidden="true">${marker}</td><td class="lw-diff__code">${content || "&nbsp;"}</td></tr>`;
}

// Word-level diff between two changed lines. Returns {left,right} HTML with
// <ins>/<del> spans. `content` here is already-escaped line text.
export function wordDiff(leftText, rightText) {
  const leftWords = tokenizeLine(leftText);
  const rightWords = tokenizeLine(rightText);
  const table = lcsTable(leftWords, rightWords);
  const leftOut = [];
  const rightOut = [];
  let i = leftWords.length;
  let j = rightWords.length;
  while (i > 0 && j > 0) {
    if (leftWords[i - 1] === rightWords[j - 1]) {
      leftOut.unshift({ text: leftWords[i - 1], same: true });
      rightOut.unshift({ text: rightWords[j - 1], same: true });
      i -= 1;
      j -= 1;
    } else if (table[i][j - 1] >= table[i - 1][j]) {
      rightOut.unshift({ text: rightWords[j - 1], same: false });
      j -= 1;
    } else {
      leftOut.unshift({ text: leftWords[i - 1], same: false });
      i -= 1;
    }
  }
  while (j > 0) {
    rightOut.unshift({ text: rightWords[j - 1], same: false });
    j -= 1;
  }
  while (i > 0) {
    leftOut.unshift({ text: leftWords[i - 1], same: false });
    i -= 1;
  }
  return {
    left: renderWordDiff(leftOut, "del"),
    right: renderWordDiff(rightOut, "ins"),
  };
}

// Tokens are pre-escaped fragments; split on spaces but keep them attached.
export function tokenizeLine(textValue) {
  return String(textValue || "").split(/(\s+)/).filter((t) => t !== "");
}

export function renderWordDiff(parts, tag) {
  return parts
    .map((part) => (part.same ? part.text : `<${tag}>${part.text}</${tag}>`))
    .join("");
}

// -- Focus trap ------------------------------------------------------------

export function trapTab(event, container) {
  const focusable = container.querySelectorAll(
    'button:not([disabled]), [href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
  );
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}
