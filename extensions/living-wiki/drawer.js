// @ts-check
/// <reference path="../msty-extension-api.d.ts" />

// Native drawer entry for Living Wiki. The full view opens this via
// msty.ui.openDrawer({ entry: "drawer.js", context }). The host renders the
// native, resizable drawer chrome (title, close, scrim, footer actions); this
// module owns the body: the review diff viewer / editor, or the settings form.
//
// Communication: the opener passes context ({ mode, reviewId?, snapshot }) and
// this module reads it from mount({ context }) plus surface.updated events.
// Buttons call core.js then msty.surface.close({ action }) so the opener's
// openDrawer() promise resolves and the full view can refresh.

import {
  VIEW_ID,
  acceptReview,
  editReview,
  getViewSnapshot,
  rejectReview,
  removeWiki,
  runIngest,
  saveProjectSettings,
  createProjectFromFolder,
} from "./core.js";
import "./view.css";
import {
  ICONS,
  icon,
  escapeHtml,
  renderMarkdown,
  lineDiff,
  diffBlockHtml,
  reviewChanges,
  reviewChangeByPath,
  text,
  titleFromPath,
  normalizePagePath,
  joinList,
  sliderReadout,
  errorMessage,
} from "./shared.js";

const DIFF_MODES = ["diff", "split", "proposed", "source"];
const DIFF_MODE_OPTIONS = [
  { value: "proposed", label: "Proposed" },
  { value: "diff", label: "Diff" },
  { value: "split", label: "Split" },
  { value: "source", label: "Source" },
];

/** @param {Msty.SurfaceMountContext} params */
export async function mount({ root, msty, context, extension }) {
  const state = {
    context: normalizeContext(context),
    diffMode: "proposed",
    diffMenuOpen: false,
    editing: null, // null | { reviewId, changePath, text }
    linkPreview: null, // null | { path, markdown }
    settingsDraft: null,
    busy: false,
    staleReviewMessage: "",
  };
  applyContext(state.context);
  root.innerHTML = `<div id="lw-drawer-app"></div>`;
  const appEl = root.querySelector("#lw-drawer-app");
  hideHostDrawerFooter();

  // Event delegation for clicks + inputs.
  root.addEventListener("click", (event) => {
    const previewLink = event.target?.closest?.(".lw-prose--preview a[href]");
    if (previewLink && root.contains(previewLink)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const trigger = event.target?.closest?.("[data-action]");
    if (state.diffMenuOpen && !event.target?.closest?.("[data-review-mode]")) {
      state.diffMenuOpen = false;
      render();
    }
    if (!trigger || trigger.disabled) return;
    void handleAction(
      trigger.getAttribute("data-action"),
      trigger.getAttribute("data-id"),
      trigger.getAttribute("data-path"),
    );
  });

  root.addEventListener("input", (event) => {
    const target = event.target;
    if (target instanceof HTMLTextAreaElement && target.dataset.field === "review-edit") {
      if (state.editing) state.editing.text = target.value;
      return;
    }
    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLSelectElement ||
      target instanceof HTMLTextAreaElement
    ) {
      const key = target.dataset.setting;
      if (!key) return;
      let value;
      if (target.type === "checkbox") value = target.checked;
      else if (target.type === "radio") {
        if (!target.checked) return;
        value = target.value;
      } else value = target.value;
      state.settingsDraft = { ...state.settingsDraft, [key]: value };
      if (key === "pdfMaxPages") {
        const readout = appEl.querySelector("[data-slider-readout]");
        if (readout) readout.textContent = sliderReadout(value);
      }
    }
  });

  // The host emits surface.updated on theme/resize/context changes. We only
  // care when a genuinely different context arrives (the opener could refresh
  // the review); otherwise re-rendering would drop an in-flight edit. Our own
  // mutations refresh the snapshot directly via reloadReviewIntoContext().
  const disposeSurface = msty.surface?.on?.("*", (event) => {
    if (event.type !== "surface.updated") return;
    const next = normalizeContext(event.data?.context);
    if (!next) return;
    const sameReview = next.mode === state.context.mode && next.reviewId === state.context.reviewId;
    if (sameReview && next.snapshot === state.context.snapshot) return;
    state.context = next;
    applyContext(next);
    state.editing = null;
    state.linkPreview = null;
    state.staleReviewMessage = "";
    render();
  });
  window.addEventListener("pagehide", () => disposeSurface?.(), { once: true });

  function applyContext(ctx) {
    if (ctx.mode === "settings") {
      state.settingsDraft = settingsFromSnapshot(ctx.snapshot);
    }
  }

  function hideHostDrawerFooter() {
    const surfaceId =
      text(extension?.surfaceId, "") ||
      text(msty.extension?.surfaceId, "") ||
      (state.context.mode === "settings" ? "living_wiki_settings" : "living_wiki_review");
    if (typeof msty.ui?.updateSurface !== "function" || !surfaceId) return;
    void Promise.resolve(
      msty.ui.updateSurface({
        kind: "drawer",
        id: surfaceId,
        hideFooter: true,
        actions: [],
        closeLabel: null,
      }),
    ).catch(() => undefined);
  }

  // -- Actions -------------------------------------------------------------

  async function handleAction(action, id, path) {
    switch (action) {
      case "diff-mode":
        setDiffMode(path);
        break;
      case "toggle-diff-mode":
        state.diffMenuOpen = !state.diffMenuOpen;
        render();
        break;
      case "preview-link":
        await openPreviewLink(id, path);
        break;
      case "preview-back":
        state.linkPreview = null;
        render();
        break;
      case "review-edit": {
        const review = currentReview();
        const change = reviewChangeByPath(review, path);
        state.editing = {
          reviewId: id,
          changePath: change?.path || "",
          text: change?.proposedMarkdown || review?.proposedMarkdown || "",
        };
        render();
        break;
      }
      case "review-cancel":
        state.editing = null;
        render();
        break;
      case "review-save":
        await runAction(async () => {
          await editReview(msty, id, state.editing?.text ?? "", state.editing?.changePath ?? "");
          state.editing = null;
          await reloadReviewIntoContext();
          render();
        });
        break;
      case "review-accept":
        await runAction(async () => {
          await acceptReview(msty, id);
          state.editing = null;
          // Accepted -> close so the full view refreshes.
          msty.surface?.close?.({ action: "accepted", reviewId: id });
        });
        break;
      case "review-reject":
        await runAction(async () => {
          await rejectReview(msty, id);
          state.editing = null;
          msty.surface?.close?.({ action: "rejected", reviewId: id });
        });
        break;
      case "review-rerun": {
        const review = currentReview();
        const sourcePath = review?.sourceRefs?.[0]?.path;
        const reviewId = review?.id || id || state.context.reviewId;
        // When this proposal has no single source to re-read, regenerating
        // forces a full re-read of every source. Confirm before doing that so
        // it's never a surprise.
        if (!sourcePath && typeof msty.ui?.confirm === "function") {
          const decision = await msty.ui.confirm({
            title: "Regenerate from all sources?",
            message:
              "This proposal isn't tied to a single source file, so regenerating will re-read every source in the wiki and prepare fresh proposals.",
            confirmLabel: "Re-read all sources",
            cancelLabel: "Cancel",
            tone: "default",
          }).catch(() => null);
          if (!decision || decision.confirmed !== true) return;
        }
        await runAction(async () => {
          const result = await runIngest(msty, {
            mode: "force",
            paths: sourcePath ? [sourcePath] : [],
            source: "view",
          });
          const matched = await reloadReviewIntoContext({
            sourcePath,
            reviewId,
            allowFallback: !sourcePath,
          });
          if (sourcePath && Number(result?.changedSources || 0) === 0) {
            const message =
              `${result?.summary || "Regenerate did not read the source file."} ` +
              `Check that ${sourcePath} still exists and is included in this wiki's source settings, then run Update now.`;
            state.staleReviewMessage = message;
            notify(message, "warning");
          } else if (!matched) {
            const message =
              "Regenerate finished, but no replacement review was created for this proposal. " +
              "Run Update now to refresh the review list.";
            state.staleReviewMessage = message;
            notify(message, "warning");
          }
          render();
        });
        break;
      }
      case "save-settings":
        await runAction(async () => {
          await saveProjectSettings(msty, normalizedSettingsDraftFrom(state.settingsDraft));
          msty.surface?.close?.({ action: "settings-saved" });
        });
        break;
      case "remove-wiki":
        await confirmAndRemoveWiki();
        break;
      case "choose-folder":
        await runAction(async () => {
          const allowed = await msty.permissions?.ensure?.({
            permissions: ["files.read", "files.write"],
            reason: "Choose the folder for your wiki and source files.",
            openReview: true,
          });
          if (allowed && allowed.ok === false) {
            throw new Error("Review file access before choosing a folder.");
          }
          const picked = await msty.resources.pickFolder({ title: "Choose Living Wiki folder" });
          if (picked.cancelled || !picked.resources?.[0]) return;
          await createProjectFromFolder(msty, picked.resources[0]);
          msty.surface?.close?.({ action: "folder-changed" });
        });
        break;
      case "show-folder":
        await openWikiFolder();
        break;
      case "copy-folder-path":
        await copyFolderPath();
        break;
      case "close":
        msty.surface?.close?.({ action: "dismissed" });
        break;
      default:
        break;
    }
  }

  async function confirmAndRemoveWiki() {
    const project = state.context.snapshot?.project || {};
    const wikiId = text(project.wikiId, "");
    if (!wikiId) {
      notify("Choose a wiki to remove.", "warning");
      return;
    }

    if (typeof msty.ui?.confirm === "function") {
      const decision = await msty.ui.confirm({
        id: "living_wiki_remove_wiki_from_settings",
        title: "Remove from Living Wiki?",
        body: `Remove ${project.name || "this wiki"} from the Living Wiki list. This does not delete the folder or any wiki files.`,
        confirmLabel: "Remove from list",
        cancelLabel: "Cancel",
        tone: "danger",
      }).catch(() => null);
      if (!decision?.confirmed) return;
    }

    await runAction(async () => {
      await removeWiki(msty, wikiId);
      await syncFullViewSnapshot(await getViewSnapshot(msty));
      msty.surface?.close?.({ action: "wiki-removed", wikiId });
    });
  }

  async function runAction(callback) {
    if (state.busy) return;
    const scrollTop = drawerScrollTop();
    state.busy = true;
    render({ scrollTop });
    try {
      await callback();
    } catch (error) {
      notify(errorMessage(error), "error");
    } finally {
      state.busy = false;
      render({ scrollTop });
    }
  }

  // The drawer captured its snapshot at mount. After a mutation (edit saved,
  // regenerate) the server-side state changed, so re-fetch a fresh snapshot
  // and re-point at the pending review that now covers this source. Without
  // this, Accept-after-Regenerate would act on stale proposal text.
  async function reloadReviewIntoContext(options = {}) {
    if (typeof getViewSnapshot !== "function") return null;
    let next;
    try {
      next = await getViewSnapshot(msty);
    } catch {
      return null;
    }
    if (!next) return null;
    const before = currentReview();
    const sourcePath = text(options.sourcePath, "") || before?.sourceRefs?.[0]?.path;
    const reviewId = text(options.reviewId, "") || state.context.reviewId;
    const allowFallback = options.allowFallback !== false;
    const pending = (next.reviewIndex?.reviews || []).filter((r) => r.status === "pending");
    // Prefer a review covering the same source; else keep the same id if still
    // pending. Only use the newest pending review for broad refreshes; a
    // targeted regenerate must not switch to an unrelated proposal.
    const match =
      (sourcePath && pending.find((r) => r.sourceRefs?.some((s) => s.path === sourcePath))) ||
      pending.find((r) => r.id === reviewId) ||
      (allowFallback ? pending[0] || before : null);
    state.context = {
      ...state.context,
      snapshot: next,
      reviewId: match?.id || reviewId || state.context.reviewId,
    };
    // An edit/regenerate invalidates any in-flight editor text.
    state.editing = null;
    state.linkPreview = null;
    state.staleReviewMessage = match ? "" : state.staleReviewMessage;
    if (state.context.mode === "settings") {
      state.settingsDraft = settingsFromSnapshot(next);
    }
    await syncFullViewSnapshot(next);
    return match;
  }

  async function openWikiFolder() {
    const path = text(state.context.snapshot?.project?.rootPath, "");
    if (!path) {
      notify("Choose a wiki folder first.", "warning");
      return;
    }
    if (typeof msty.app?.revealPath === "function") {
      try {
        await msty.app.revealPath({ path });
        return;
      } catch (error) {
        notify(errorMessage(error), "error");
        return;
      }
    }
    if (typeof msty.clipboard?.writeText === "function") {
      try {
        await msty.clipboard.writeText(path);
        notify("Folder path copied.");
        return;
      } catch {
        // Fall through to the capability warning below.
      }
    }
    notify("Show in folder is not available here.", "warning");
  }

  async function copyFolderPath() {
    const path = text(state.context.snapshot?.project?.rootPath, "");
    if (!path) {
      notify("Choose a wiki folder first.", "warning");
      return;
    }
    if (typeof msty.clipboard?.writeText !== "function") {
      notify("Copy is not available here.", "warning");
      return;
    }
    try {
      await msty.clipboard.writeText(path);
      notify("Folder path copied.");
    } catch (error) {
      notify(errorMessage(error), "error");
    }
  }

  async function openPreviewLink(hrefValue, basePath) {
    const href = text(hrefValue, "").trim();
    if (!href) return;
    if (href.startsWith("#")) {
      notify("This link points inside the preview.");
      return;
    }

    if (isExternalLink(href)) {
      if (isBrowserLink(href) && openBrowserLink(href)) {
        notify("Opened link in browser.");
        return;
      }
      await copyPreviewTarget(href, "External link copied.");
      return;
    }

    const project = state.context.snapshot?.project || {};
    const rootPath = text(project.rootPath, "");
    const targetPath = resolvePreviewLinkPath(basePath, href);
    if (!rootPath || !targetPath) {
      await copyPreviewTarget(href, "Link copied.");
      return;
    }

    const absolutePath = joinProjectPath(rootPath, targetPath);
    try {
      const result = await msty.resources?.readText?.({ path: absolutePath, maxBytes: 1000000 });
      state.linkPreview = {
        path: targetPath,
        markdown: text(result?.text, ""),
      };
      state.editing = null;
      render();
      return;
    } catch {
      notify(`Could not open ${targetPath}.`, "warning");
    }
  }

  async function copyPreviewTarget(value, message) {
    if (typeof msty.clipboard?.writeText === "function") {
      try {
        await msty.clipboard.writeText(value);
        notify(message);
        return;
      } catch {
        // Keep the review drawer stable even if clipboard access is unavailable.
      }
    }
    notify(value, "warning");
  }

  async function syncFullViewSnapshot(snapshot) {
    await safe(
      () =>
        msty.ui?.updateSurface?.({
          id: VIEW_ID,
          kind: "fullView",
          context: snapshot,
        }),
      null,
    );
  }

  // -- Data ----------------------------------------------------------------

  function currentReview() {
    if (state.staleReviewMessage) return null;
    const reviews = pendingReviews();
    return reviews.find((item) => item.id === state.context.reviewId) || reviews[0] || null;
  }

  function pendingReviews() {
    return (state.context.snapshot?.reviewIndex?.reviews || [])
      .filter((review) => review.status === "pending")
      .map((review) => ({ ...review, changes: reviewChanges(review) }));
  }

  // -- Render --------------------------------------------------------------

  function render(options = {}) {
    appEl.toggleAttribute("data-busy", state.busy);
    appEl.innerHTML = state.context.mode === "settings"
      ? settingsHtml()
      : state.linkPreview
        ? linkPreviewHtml()
        : reviewHtml();
    appEl.dataset.mode = state.context.mode;
    restoreDrawerScrollTop(options.scrollTop);
  }

  function drawerScrollTop() {
    const scroller = appEl.querySelector(".lw-drawer-scroll");
    return scroller instanceof HTMLElement ? scroller.scrollTop : 0;
  }

  function restoreDrawerScrollTop(value) {
    if (!Number.isFinite(value) || value <= 0) return;
    const scroller = appEl.querySelector(".lw-drawer-scroll");
    if (scroller instanceof HTMLElement) scroller.scrollTop = value;
  }

  function linkPreviewHtml() {
    const preview = state.linkPreview || {};
    return `
      <div class="lw-drawer-content lw-drawer-content--link-preview">
        <div class="lw-drawer-scroll">
          <section class="lw-review-summary">
            <div class="lw-review-summary__main">
              <span class="lw-review-summary__eyebrow">Linked wiki page</span>
              <h3>${escapeHtml(titleFromPath(preview.path))}</h3>
              <p>${escapeHtml(preview.path || "Wiki page")}</p>
            </div>
          </section>
          ${preview.markdown ? previewProseHtml(preview.markdown, "", preview.path) : `<p class="lw-empty">This linked page is empty.</p>`}
        </div>
        ${drawerActionsHtml(
          `<button class="btn btn--primary" type="button" data-action="preview-back">${icon("chevron-right")} Back to review</button>`,
          "Preview actions",
        )}
      </div>
    `;
  }

  function reviewHtml() {
    const review = currentReview();
    if (!review) {
      if (state.staleReviewMessage) {
        return `<div class="lw-empty-state"><span class="lw-empty-state__icon">${icon("info")}</span><h3>Review needs regenerate</h3><p>${escapeHtml(state.staleReviewMessage)}</p></div>`;
      }
      return `<div class="lw-empty-state"><span class="lw-empty-state__icon">${icon("check")}</span><h3>All caught up</h3><p>This proposal is no longer waiting.</p></div>`;
    }
    const editing = state.editing && state.editing.reviewId === review.id;
    const changes = review.changes || [];
    return `
      <div class="lw-drawer-content">
        <div class="lw-drawer-scroll">
          ${
            review.conflict
              ? `<div class="lw-callout lw-callout--warn">${icon("sprout")}<span>This page changed after the proposal was prepared. Regenerate before accepting so your latest edits are kept.</span></div>`
              : ""
          }
          ${editing ? editHtml(review) : changesHtml(review, changes)}
        </div>
        ${drawerActionsHtml(reviewFooterHtml(review, editing), "Review actions", "review")}
      </div>
    `;
  }

  function changesHtml(review, changes) {
    if (!changes.length) {
      return `<p class="lw-empty">This proposal has no page changes to show.</p>`;
    }
    return `<div class="lw-changes">${changes.map((change, index) => changeSectionHtml(review, change, index)).join("")}</div>`;
  }

  function reviewModeMenuHtml() {
    const current = DIFF_MODE_OPTIONS.find((option) => option.value === state.diffMode) || DIFF_MODE_OPTIONS[0];
    return `
      <div class="lw-review-mode" data-review-mode>
        <button class="lw-review-mode__trigger" type="button" data-action="toggle-diff-mode" aria-haspopup="menu" aria-expanded="${state.diffMenuOpen}" aria-label="Change view">
          <span>${escapeHtml(current.label)}</span>
          ${icon("chevron-down")}
        </button>
        ${
          state.diffMenuOpen
            ? `<div class="lw-review-mode__menu" role="menu" aria-label="Change view">
                ${DIFF_MODE_OPTIONS.map((option) => `
                  <button class="lw-review-mode__item${option.value === state.diffMode ? " is-active" : ""}" type="button" role="menuitemradio" aria-checked="${option.value === state.diffMode}" data-action="diff-mode" data-path="${escapeHtml(option.value)}">
                    ${option.value === state.diffMode ? icon("check") : `<span class="lw-review-mode__check"></span>`}
                    <span>${escapeHtml(option.label)}</span>
                  </button>
                `).join("")}
              </div>`
            : ""
        }
      </div>
    `;
  }

  function setDiffMode(mode) {
    state.diffMode = DIFF_MODES.includes(mode) ? mode : "proposed";
    state.diffMenuOpen = false;
    render();
  }

  function changeSectionHtml(review, change, index) {
    const before = text(change.beforeMarkdown, "");
    const proposed = change.proposedMarkdown || "";
    const isNew = !before;
    const showModeMenu = index === 0;
    const head = `
      <div class="lw-change__head">
        <div class="lw-change__title">
          <div class="lw-change__title-row">
            <div class="lw-change__title-main">
              <h4>${escapeHtml(change.title || titleFromPath(change.path))}</h4>
            </div>
            <div class="lw-change__title-actions">
              <button class="btn btn--ghost btn--icon btn--sm lw-change__edit" type="button" data-action="review-edit" data-id="${escapeHtml(review.id)}" data-path="${escapeHtml(change.path)}" title="Edit" aria-label="Edit proposed page" ${disabled()}>${icon("pencil")}</button>
              ${showModeMenu ? reviewModeMenuHtml() : ""}
            </div>
          </div>
          <code class="lw-change__path">${escapeHtml(change.path)}</code>
        </div>
      </div>`;
    if (isNew) return `<section class="lw-change">${head}${singleChangeBody(state.diffMode, proposed, change.path)}</section>`;
    return `<section class="lw-change">${head}${compareChangeBody(state.diffMode, before, proposed, change.path)}</section>`;
  }

  function singleChangeBody(mode, proposed, basePath = "") {
    if (mode === "source") return `<pre class="lw-md lw-md--after">${escapeHtml(proposed)}</pre>`;
    if (mode === "proposed" || mode === "split") {
      return previewProseHtml(proposed, "", basePath);
    }
    return diffBlockHtml(lineDiff("", proposed));
  }

  function compareChangeBody(mode, before, proposed, basePath = "") {
    if (mode === "source") {
      return `
        <div class="lw-compare">
          <div class="lw-compare__col">
            <span class="lw-compare__label">Current</span>
            <pre class="lw-md lw-md--before">${escapeHtml(before)}</pre>
          </div>
          <div class="lw-compare__col">
            <span class="lw-compare__label lw-compare__label--new">Proposed</span>
            <pre class="lw-md lw-md--after">${escapeHtml(proposed)}</pre>
          </div>
        </div>`;
    }
    if (mode === "proposed") {
      return previewProseHtml(proposed, "", basePath);
    }
    if (mode === "split") {
      return `
        <div class="lw-compare lw-compare--scroll">
          <div class="lw-compare__col">
            <span class="lw-compare__label">Current</span>
            ${previewProseHtml(before, "lw-prose--dim", basePath)}
          </div>
          <div class="lw-compare__col">
            <span class="lw-compare__label lw-compare__label--new">Proposed</span>
            ${previewProseHtml(proposed, "", basePath)}
          </div>
        </div>`;
    }
    return `
      <div class="lw-diff__labels" aria-hidden="true">
        <span>Current</span>
        <span>Proposed</span>
      </div>
      ${diffBlockHtml(lineDiff(before, proposed))}
    `;
  }

  function previewProseHtml(markdown, extraClass = "", basePath = "") {
    const classes = ["lw-prose", "lw-prose--card", "lw-prose--preview", extraClass].filter(Boolean).join(" ");
    return `<div class="${classes}">${renderPreviewMarkdown(markdown, basePath, state.busy)}</div>`;
  }

  function editHtml(review) {
    return `
      <section class="lw-change">
        <div class="lw-change__head">
          <div class="lw-change__title">
            <span class="lw-change__eyebrow">Editing</span>
            <h4>${escapeHtml(state.editing.changePath || "Proposed page")}</h4>
          </div>
        </div>
        <textarea class="lw-editor" data-field="review-edit" rows="20" spellcheck="false" autofocus>${escapeHtml(state.editing.text)}</textarea>
      </section>`;
  }

  function reviewFooterHtml(review, editing) {
    if (editing) {
      return `
        <button class="btn btn--primary" type="button" data-action="review-save" data-id="${escapeHtml(review.id)}" ${disabled()}>${state.busy ? `<span class="lw-spin"></span>` : ""}${icon("check")} Save edit</button>
        <button class="btn" type="button" data-action="review-cancel">Cancel</button>
      `;
    }
    return `
      <button class="btn btn--primary" type="button" data-action="review-accept" data-id="${escapeHtml(review.id)}" ${disabled()}>${state.busy ? `<span class="lw-spin"></span>` : ""}${icon("check")} Accept</button>
      <button class="btn" type="button" data-action="review-rerun" data-id="${escapeHtml(review.id)}" ${disabled()}>${icon("sync")} Regenerate</button>
      <button class="btn btn--danger-quiet" type="button" data-action="review-reject" data-id="${escapeHtml(review.id)}" ${disabled()}>Reject</button>
    `;
  }

  // -- Settings ------------------------------------------------------------

  function settingsHtml() {
    const settings = state.settingsDraft || {};
    const project = state.context.snapshot?.project || {};
    const rootPath = text(project.rootPath, "");
    const folderDisplay = rootPath ? folderTailPath(rootPath) : "No folder chosen";
    const revealLabel = showInFolderLabel();
    return `
      <div class="lw-drawer-content lw-settings">
        <div class="lw-drawer-scroll">
          <section class="lw-settings-summary">
            <div class="lw-settings-summary__main">
              <span class="lw-settings-summary__eyebrow">Current wiki</span>
              ${titleField("name", settings.name || project.name || "Living Wiki", "Product notes")}
              ${textareaField(
                "description",
                "About this wiki",
                settings.description || "",
                settings.autoDescription || "What kind of information is in this wiki?",
                "Helps the assistant recognize when this wiki may have a useful answer. Leave blank to keep it updated automatically.",
              )}
              <div class="lw-field">
                <span class="lw-field__label">Privacy</span>
                ${segmented("sensitivity", settings.sensitivity || "normal", [
                  { value: "normal", label: "Normal" },
                  { value: "sensitive", label: "Sensitive" },
                  { value: "restricted", label: "Restricted" },
                ])}
                <p class="lw-field__hint">Sensitive wikis are not suggested automatically. Use Restricted for highly private material.</p>
              </div>
              <div class="lw-field">
                <span class="lw-field__label">Use in chat</span>
                ${segmented("chatVisibility", settings.chatVisibility || "available", [
                  { value: "available", label: "Show" },
                  { value: "ask", label: "Ask first" },
                  { value: "never", label: "Hide" },
                ])}
                <p class="lw-field__hint">Hidden wikis do not appear as knowledge-source choices.</p>
              </div>
            </div>
          </section>

          <section class="lw-set">
            <div class="lw-set__head"><h3>Folder</h3><p>Choose the folder this wiki uses.</p></div>
            <div class="lw-folder" aria-label="${escapeHtml(rootPath || "No folder chosen")}">
              <span class="lw-folder__path" title="${escapeHtml(rootPath || "No folder chosen")}">
                <code><bdi>${escapeHtml(folderDisplay)}</bdi></code>
              </span>
              <div class="lw-folder__actions">
                <button class="btn btn--ghost btn--icon btn--sm" type="button" data-action="copy-folder-path" title="Copy full path" aria-label="Copy full path" ${disabled(!rootPath)}>${icon("copy")}</button>
                <button class="btn btn--ghost btn--icon btn--sm" type="button" data-action="choose-folder" title="Change folder" aria-label="Change folder" ${disabled()}>${icon("pencil")}</button>
                <button class="btn btn--ghost btn--icon btn--sm" type="button" data-action="show-folder" title="${escapeHtml(revealLabel)}" aria-label="${escapeHtml(revealLabel)}" ${disabled(!rootPath)}>${icon("folder-open")}</button>
              </div>
            </div>
          </section>

          <section class="lw-set">
            <div class="lw-set__head"><h3>Files</h3><p>Choose which source files Living Wiki reads.</p></div>
            ${textField("fileTypes", "Files to read", joinList(settings.fileTypes), "md, txt, pdf")}
            ${textField("ignorePatterns", "Files to skip", joinList(settings.ignorePatterns), "drafts, *.tmp")}
          </section>

          <section class="lw-set">
            <div class="lw-set__head"><h3>Documents</h3></div>
            <div class="lw-field">
              <div class="lw-field__top"><span>PDF page limit</span><span class="lw-slider-val" data-slider-readout>${sliderReadout(settings.pdfMaxPages)}</span></div>
              <input type="range" min="1" max="120" step="1" data-setting="pdfMaxPages" value="${escapeHtml(String(settings.pdfMaxPages ?? 40))}" />
              <p class="lw-field__hint">How many pages to read from each PDF.</p>
            </div>
            <div class="lw-field">
              <span class="lw-field__label">Scanned pages</span>
              ${segmented("ocr", settings.ocr === "off" ? "off" : "auto", [
                { value: "auto", label: "Auto" },
                { value: "off", label: "Off" },
              ])}
              <p class="lw-field__hint">Read text from scanned PDFs when needed.</p>
            </div>
          </section>

          <section class="lw-set">
            <div class="lw-set__head"><h3>Updates</h3></div>
            ${switchRow("reviewBeforeApply", "Review changes before they apply", "Recommended. Proposed changes wait for your approval.", settings.reviewBeforeApply)}
            ${switchRow("autoApplySourcePages", "Refresh source summaries automatically", "Keep per-file summaries current without review.", settings.autoApplySourcePages)}
          </section>

          <section class="lw-set lw-settings-danger">
            <div class="lw-set__head">
              <h3>Remove wiki</h3>
              <p>This only removes it from the Living Wiki list. Your folder and files stay untouched.</p>
            </div>
            <button class="btn btn--danger-quiet lw-settings-danger__button" type="button" data-action="remove-wiki" ${disabled()}>Remove from Living Wiki</button>
          </section>
        </div>

        ${drawerActionsHtml(
          `<button class="btn btn--primary" type="button" data-action="save-settings" ${disabled()}>Save changes</button>`,
          "Settings actions",
        )}
      </div>
    `;
  }

  // -- Small render helpers ------------------------------------------------

  function drawerActionsHtml(actionsHtml, label, modifier = "") {
    const modifierClass = modifier ? ` lw-drawer__actions--${modifier}` : "";
    return `
      <div class="lw-drawer__actions${modifierClass}" aria-label="${escapeHtml(label)}">
        <div class="lw-drawer__actions-main">
          <button class="btn" type="button" data-action="close" aria-label="Close drawer">${icon("x")} Close</button>
          ${actionsHtml}
        </div>
      </div>
    `;
  }

  function disabled(condition = false) {
    return state.busy || condition ? "disabled" : "";
  }

  function switchRow(key, label, hint, value) {
    return `
      <label class="lw-switch">
        <span class="lw-switch__text"><span class="lw-switch__label">${escapeHtml(label)}</span>${hint ? `<span class="lw-switch__hint">${escapeHtml(hint)}</span>` : ""}</span>
        <input type="checkbox" data-setting="${escapeHtml(key)}" ${value ? "checked" : ""} />
        <span class="lw-switch__track" aria-hidden="true"></span>
      </label>
    `;
  }

  function segmented(key, current, options) {
    return `<div class="lw-segmented" role="radiogroup">${options
      .map(
        (option) =>
          `<label class="lw-segmented__opt${option.value === current ? " is-active" : ""}"><input type="radio" name="set-${escapeHtml(key)}" data-setting="${escapeHtml(key)}" value="${escapeHtml(option.value)}" ${option.value === current ? "checked" : ""} /><span>${escapeHtml(option.label)}</span></label>`,
      )
      .join("")}</div>`;
  }

  function textField(key, label, value, placeholder = "") {
    return `
      <label class="lw-field">
        <span class="lw-field__label">${escapeHtml(label)}</span>
        <input type="text" data-setting="${escapeHtml(key)}" value="${escapeHtml(value ?? "")}" placeholder="${escapeHtml(placeholder)}" />
      </label>
    `;
  }

  function textareaField(key, label, value, placeholder = "", hint = "") {
    return `
      <label class="lw-field">
        <span class="lw-field__label">${escapeHtml(label)}</span>
        <textarea data-setting="${escapeHtml(key)}" rows="3" placeholder="${escapeHtml(placeholder)}">${escapeHtml(value ?? "")}</textarea>
        ${hint ? `<span class="lw-field__hint">${escapeHtml(hint)}</span>` : ""}
      </label>
    `;
  }

  function titleField(key, value, placeholder = "") {
    return `
      <label class="lw-title-field">
        <span class="sr-only">Wiki name</span>
        <input type="text" data-setting="${escapeHtml(key)}" value="${escapeHtml(value ?? "")}" placeholder="${escapeHtml(placeholder)}" aria-label="Wiki name" />
      </label>
    `;
  }

  // -- Toast (drawer-local; host chrome already shows toasts, keep minimal) -

  let toastTimer;
  function notify(message, tone = "info") {
    if (!message) return;
    // Prefer the host toast so it matches the rest of the app.
    safe(() => msty.ui?.showToast?.({ title: message, tone }), null);
    clearTimeout(toastTimer);
  }

  render();
}

// -- Helpers ---------------------------------------------------------------

function normalizeContext(value) {
  const candidate = value && typeof value === "object" ? value : null;
  if (!candidate) return { mode: "review", snapshot: null };
  const mode = candidate.mode === "settings" ? "settings" : "review";
  return {
    mode,
    reviewId: text(candidate.reviewId, ""),
    snapshot: candidate.snapshot || null,
  };
}

function settingsFromSnapshot(snapshot) {
  const settings = snapshot?.project?.settings || {};
  const project = snapshot?.project || {};
  return {
    name: project.name || "Living Wiki",
    description: project.description || "",
    autoDescription: snapshot?.autoDescription || "",
    sensitivity: normalizeSensitivity(project.sensitivity),
    chatVisibility: normalizeChatVisibility(project.chatVisibility),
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

function normalizedSettingsDraftFrom(draft) {
  const safeDraft = draft && typeof draft === "object" ? draft : {};
  return {
    ...safeDraft,
    name: text(safeDraft.name, "Living Wiki"),
    description: text(safeDraft.description, ""),
    sensitivity: normalizeSensitivity(safeDraft.sensitivity),
    chatVisibility: normalizeChatVisibility(safeDraft.chatVisibility),
    pdfMaxPages: Number(safeDraft.pdfMaxPages) || 40,
    reviewBeforeApply: safeDraft.reviewBeforeApply === true,
    autoApplySourcePages: safeDraft.autoApplySourcePages === true,
  };
}

function renderPreviewMarkdown(source, basePath = "", disabled = false) {
  return renderMarkdown(source).replace(
    /<a href="([^"]*)" rel="noopener noreferrer">([\s\S]*?)<\/a>/g,
    (_match, href, label) =>
      `<button class="lw-preview-link" type="button" data-action="preview-link" data-id="${escapeHtml(href)}" data-path="${escapeHtml(basePath)}" title="Open wiki link: ${escapeHtml(href)}" ${disabled ? "disabled" : ""}>${label}</button>`,
  );
}

function isExternalLink(href) {
  return /^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("//");
}

function isBrowserLink(href) {
  return /^(https?:|mailto:)/i.test(href);
}

function openBrowserLink(href) {
  try {
    const opened = window.open(href, "_blank", "noopener,noreferrer");
    return Boolean(opened);
  } catch {
    return false;
  }
}

function resolvePreviewLinkPath(basePath, href) {
  const cleanHref = normalizePagePath(String(href || "").split("#")[0].split("?")[0]);
  if (!cleanHref) return "";
  if (cleanHref.startsWith("wiki/") || cleanHref.startsWith("sources/") || cleanHref.startsWith("reviews/")) {
    return cleanHref;
  }
  const cleanBase = normalizePagePath(basePath);
  const baseDir = cleanBase.includes("/") ? cleanBase.slice(0, cleanBase.lastIndexOf("/")) : "";
  return normalizeRelativeSegments([baseDir, cleanHref].filter(Boolean).join("/"));
}

function normalizeRelativeSegments(path) {
  const parts = [];
  for (const part of normalizePagePath(path).split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      parts.pop();
      continue;
    }
    parts.push(part);
  }
  return parts.join("/");
}

function joinProjectPath(rootPath, relativePath) {
  const base = String(rootPath || "").replace(/\/+$/g, "");
  const rest = normalizePagePath(relativePath);
  return rest ? `${base}/${rest}` : base;
}

function folderTailPath(path) {
  const value = text(path, "");
  if (!value) return "No folder chosen";
  const parts = value.replace(/\\/g, "/").split("/").filter(Boolean);
  const folder = parts[parts.length - 1] || value;
  return `.../${folder}`;
}

function showInFolderLabel() {
  const nav = typeof navigator === "undefined" ? null : navigator;
  const platform = `${nav?.platform || ""} ${nav?.userAgent || ""}`.toLowerCase();
  if (platform.includes("mac")) return "Show in Finder";
  if (platform.includes("win")) return "Show in Explorer";
  return "Open Folder";
}

function normalizeSensitivity(value) {
  return value === "sensitive" || value === "restricted" ? value : "normal";
}

function normalizeChatVisibility(value) {
  return value === "ask" || value === "never" ? value : "available";
}

async function safe(callback, fallback) {
  try {
    return await callback();
  } catch {
    return fallback;
  }
}
