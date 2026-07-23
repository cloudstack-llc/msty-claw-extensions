// @ts-check
/// <reference path="../msty-extension-api.d.ts" />

import {
  acceptReview,
  createProjectFromFolder,
  getDefaultViewSnapshot,
  getViewSnapshot,
  lintWiki,
  pauseIngest,
  repairGeneratedLinks,
  rejectReview,
  removeWiki,
  resolveMissingLink,
  resumeIngest,
  selectWiki,
  startIngest,
} from "./core.js";
import "./view.css";
import {
  icon,
  chip,
  pill,
  confidencePill,
  statusPill,
  toneIconName,
  runTone,
  pageTypeIcon,
  sourceTypeIcon,
  reviewKind,
  reviewKindIcon,
  baseName,
  reviewChangeSummary,
  reviewChanges,
  pickLandingView,
  normalizePagePath,
  pageTypeFromPath,
  pageTypeLabel,
  titleFromPath,
  pageDisplayTitle,
  normalizeViewSnapshot,
  sourceTypeLabel,
  linkedPagesLabel,
  sourceWarningText,
  runStatusLabel,
  daysSince,
  relativeTime,
  snippet,
  text,
  uniquePaths,
  errorMessage,
  escapeHtml,
  safe,
  buildPageGraph,
  layoutGraph,
} from "./shared.js";

// Lenses are scoped to the active wiki (shown in the main pane). The sidebar
// owns navigation (wiki switcher + global review inbox); lenses own browsing.
const LENSES = ["review", "pages", "map", "health"];
const LENS_KEYS = { "1": "review", "2": "pages", "3": "map", "4": "health" };
const LENS_LABELS = { review: "Review", pages: "Pages", map: "Map", health: "Health" };
const MAP_VIEW_W = 1000;
const MAP_VIEW_H = 680;
const SIDEBAR_WIDTH_STORAGE_KEY = "living_wiki.sidebar_width.v1";
const DEFAULT_SIDEBAR_WIDTH = 340;
const MIN_SIDEBAR_WIDTH = 280;
const MAX_SIDEBAR_WIDTH = 520;
const SIDEBAR_WIDTH_STEP = 16;

function withoutDrawerFooter(request) {
  return {
    ...request,
    // Custom drawer entries render their own action slot. Ask supported hosts
    // to remove the host footer so the drawer does not show a duplicate Close.
    hideFooter: true,
    actions: [],
    closeLabel: null,
  };
}

function joinPath(root, ...parts) {
  const base = String(root || "").replace(/\/+$/g, "");
  const rest = parts
    .map((part) => String(part || "").replace(/^\/+|\/+$/g, ""))
    .filter(Boolean)
    .join("/");
  return rest ? `${base}/${rest}` : base;
}

function clampSidebarWidth(width, maxWidth = MAX_SIDEBAR_WIDTH) {
  const parsed = Number(width);
  if (!Number.isFinite(parsed)) return DEFAULT_SIDEBAR_WIDTH;
  const max = Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, maxWidth));
  return Math.round(Math.min(max, Math.max(MIN_SIDEBAR_WIDTH, parsed)));
}

async function readSidebarWidth(msty) {
  const stored = await safe(() => msty.storage?.local?.get?.(SIDEBAR_WIDTH_STORAGE_KEY), null);
  return clampSidebarWidth(stored);
}

async function saveSidebarWidth(msty, width) {
  await safe(() => msty.storage?.local?.set?.(SIDEBAR_WIDTH_STORAGE_KEY, clampSidebarWidth(width)), null);
}

/** @param {Msty.SurfaceMountContext} params */
export async function mount({ root, msty, context }) {
  const initialSnapshot = normalizeViewSnapshot(context);
  const state = {
    snapshot: initialSnapshot || getDefaultViewSnapshot(),
    lens: "review",
    selectedWikiId: initialSnapshot?.selectedWikiId || "",
    pageQuery: "",
    sidebarQuery: "",
    sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
    sidebarWidthTouched: false,
    sidebarResize: null,
    pageType: "all",
    pageFilterOpen: false,
    reviewMenuOpen: false,
    expandedPage: null,
    mapFocusId: null,
    mapViewport: { x: 0, y: 0, scale: 1 },
    mapDrag: null,
    lint: null,
    lintByWikiId: new Map(),
    checkingWikiIds: new Set(),
    healthCache: null,
    showAllIssues: false,
    busy: false,
    hydrating: !initialSnapshot?.project?.rootPath,
    entering: false,
  };

  root.innerHTML = `
    <div id="lw-app"></div>
    <div id="lw-toast-root" role="status" aria-live="polite" aria-atomic="true"></div>
  `;
  const appEl = root.querySelector("#lw-app");
  const toastEl = root.querySelector("#lw-toast-root");
  let fallbackDrawerEl = null;

  state.selectedWikiId = state.snapshot.selectedWikiId || state.snapshot.project?.wikiId || "";

  root.addEventListener("click", (event) => {
    const trigger = event.target?.closest?.("[data-action]");
    const closePageFilter = state.pageFilterOpen && !event.target?.closest?.("[data-page-filter]");
    const closeReviewMenu = state.reviewMenuOpen && !event.target?.closest?.("[data-review-actions]");
    const action = trigger?.getAttribute("data-action");
    const id = trigger?.getAttribute("data-id");
    const path = trigger?.getAttribute("data-path");
    if (closePageFilter || closeReviewMenu) {
      state.pageFilterOpen = false;
      state.reviewMenuOpen = false;
      render();
    }
    if (!trigger || trigger.disabled) return;
    void handleAction(action, id, path);
  });

  root.addEventListener("input", (event) => {
    const target = event.target;
    if (target instanceof HTMLInputElement && target.dataset.searchPages !== undefined) {
      state.pageQuery = target.value;
      applyPageFilter();
      return;
    }
    if (target instanceof HTMLInputElement && target.dataset.searchSidebar !== undefined) {
      state.sidebarQuery = target.value;
      applySidebarFilter();
      return;
    }
  });

  // Roving-tabindex + arrow-key navigation for the lens bar, plus 1–4 lens
  // shortcuts. Ignored while typing in any field/textarea/contenteditable.
  root.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && (state.pageFilterOpen || state.reviewMenuOpen)) {
      event.preventDefault();
      const hadReviewMenu = state.reviewMenuOpen;
      state.pageFilterOpen = false;
      state.reviewMenuOpen = false;
      render();
      if (hadReviewMenu) focusReviewMenuButton();
      else focusPageFilterButton();
      return;
    }

    const sidebarResizer = event.target?.closest?.("[data-sidebar-resize]");
    if (sidebarResizer) {
      const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
      if (keys.includes(event.key)) {
        event.preventDefault();
        const step = event.shiftKey ? SIDEBAR_WIDTH_STEP * 3 : SIDEBAR_WIDTH_STEP;
        let next = state.sidebarWidth;
        if (event.key === "ArrowLeft") next -= step;
        if (event.key === "ArrowRight") next += step;
        if (event.key === "Home") next = MIN_SIDEBAR_WIDTH;
        if (event.key === "End") next = sidebarMaxWidth();
        setSidebarWidth(next, { persist: true, user: true });
      }
      return;
    }

    const filterItem = event.target?.closest?.(".lw-filter__item");
    if (filterItem && appEl.contains(filterItem)) {
      const filterKeys = ["ArrowDown", "ArrowUp", "Home", "End"];
      if (filterKeys.includes(event.key)) {
        event.preventDefault();
        const items = [...appEl.querySelectorAll(".lw-filter__item")];
        const index = items.indexOf(filterItem);
        let next = index;
        if (event.key === "ArrowDown") next = (index + 1) % items.length;
        if (event.key === "ArrowUp") next = (index - 1 + items.length) % items.length;
        if (event.key === "Home") next = 0;
        if (event.key === "End") next = items.length - 1;
        items[next]?.focus();
      }
      return;
    }

    const menuItem = event.target?.closest?.(".lw-menu__item");
    if (menuItem && appEl.contains(menuItem)) {
      const menuKeys = ["ArrowDown", "ArrowUp", "Home", "End"];
      if (menuKeys.includes(event.key)) {
        event.preventDefault();
        const items = [...appEl.querySelectorAll(".lw-menu__item:not(:disabled)")];
        const index = items.indexOf(menuItem);
        let next = index;
        if (event.key === "ArrowDown") next = (index + 1) % items.length;
        if (event.key === "ArrowUp") next = (index - 1 + items.length) % items.length;
        if (event.key === "Home") next = 0;
        if (event.key === "End") next = items.length - 1;
        items[next]?.focus();
      }
      return;
    }

    const graphNode = event.target?.closest?.(".lw-graph__node[data-action]");
    if (graphNode && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      void handleAction(
        graphNode.getAttribute("data-action"),
        graphNode.getAttribute("data-id"),
        graphNode.getAttribute("data-path"),
      );
      return;
    }
    const lensbar = appEl.querySelector(".lw-lensbar");
    if (lensbar && event.key.startsWith("Arrow")) {
      const buttons = [...lensbar.querySelectorAll(".lw-lensbar__btn")];
      if (!buttons.length) return;
      const current = lensbar.querySelector(".lw-lensbar__btn[tabindex='0']") || document.activeElement;
      const index = buttons.indexOf(current instanceof HTMLElement ? current : buttons[0]);
      let next = index;
      if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (index + 1) % buttons.length;
      else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (index - 1 + buttons.length) % buttons.length;
      else if (event.key === "Home") next = 0;
      else if (event.key === "End") next = buttons.length - 1;
      else return;
      event.preventDefault();
      buttons[next]?.focus();
      buttons[next]?.click();
      return;
    }
    if (event.key >= "1" && event.key <= "4" && LENS_KEYS[event.key]) {
      const target = event.target;
      const editing =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        (target instanceof HTMLElement && target.isContentEditable);
      if (editing) return;
      const lens = LENS_KEYS[event.key];
      if (state.lens !== lens) {
        state.lens = lens;
        state.pageFilterOpen = false;
        state.reviewMenuOpen = false;
        state.entering = true;
        render();
      }
    }
  });

  root.addEventListener(
    "wheel",
    (event) => {
      if (state.lens !== "map") return;
      const graph = event.target?.closest?.(".lw-graph");
      if (!graph || !appEl.contains(graph)) return;
      event.preventDefault();
      const rect = graph.getBoundingClientRect();
      const origin = {
        x: ((event.clientX - rect.left) / Math.max(1, rect.width)) * MAP_VIEW_W,
        y: ((event.clientY - rect.top) / Math.max(1, rect.height)) * MAP_VIEW_H,
      };
      zoomMap(event.deltaY < 0 ? 1.1 : 0.9, origin);
    },
    { passive: false },
  );

  root.addEventListener("pointerdown", (event) => {
    const handle = event.target?.closest?.("[data-sidebar-resize]");
    if (!handle || !appEl.contains(handle) || event.button !== 0) return;
    event.preventDefault();
    state.sidebarResize = {
      pointerId: event.pointerId,
      startX: event.clientX,
      width: state.sidebarWidth,
    };
    state.sidebarWidthTouched = true;
    handle.setPointerCapture?.(event.pointerId);
    appEl.classList.add("is-resizing-sidebar");
  });

  root.addEventListener("dblclick", (event) => {
    const handle = event.target?.closest?.("[data-sidebar-resize]");
    if (!handle || !appEl.contains(handle)) return;
    setSidebarWidth(DEFAULT_SIDEBAR_WIDTH, { persist: true, user: true });
  });

  root.addEventListener("pointerdown", (event) => {
    if (state.lens !== "map" || event.button !== 0) return;
    const graph = event.target?.closest?.(".lw-graph");
    if (!graph || !appEl.contains(graph) || event.target?.closest?.("[data-action]")) return;
    const view = mapViewport();
    const rect = graph.getBoundingClientRect();
    state.mapDrag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      x: view.x,
      y: view.y,
      width: Math.max(1, rect.width),
      height: Math.max(1, rect.height),
    };
    graph.setPointerCapture?.(event.pointerId);
    appEl.querySelector(".lw-graph-shell")?.classList.add("is-panning");
  });

  root.addEventListener("pointermove", (event) => {
    const resize = state.sidebarResize;
    if (resize && resize.pointerId === event.pointerId) {
      const next = resize.width + event.clientX - resize.startX;
      setSidebarWidth(next, { user: true });
      return;
    }

    const drag = state.mapDrag;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const view = mapViewport();
    view.x = drag.x + ((event.clientX - drag.startX) / drag.width) * MAP_VIEW_W;
    view.y = drag.y + ((event.clientY - drag.startY) / drag.height) * MAP_VIEW_H;
    updateMapViewport();
  });

  for (const type of ["pointerup", "pointercancel"]) {
    root.addEventListener(type, (event) => {
      const resize = state.sidebarResize;
      if (resize && resize.pointerId === event.pointerId) {
        state.sidebarResize = null;
        appEl.classList.remove("is-resizing-sidebar");
        void saveSidebarWidth(msty, state.sidebarWidth);
        return;
      }

      const drag = state.mapDrag;
      if (!drag || drag.pointerId !== event.pointerId) return;
      state.mapDrag = null;
      appEl.querySelector(".lw-graph-shell")?.classList.remove("is-panning");
    });
  }

  const disposeSurface = msty.surface?.on?.("*", (event) => {
    if (event.type !== "surface.updated") return;
    const nextSnapshot = normalizeViewSnapshot(event.data?.context);
    if (!nextSnapshot) return;
    state.snapshot = nextSnapshot;
    render({ preservePosition: true });
  });
  let refreshInFlight = false;
  const refreshTimer = window.setInterval(() => {
    if (refreshInFlight || state.busy) return;
    refreshInFlight = true;
    void refresh()
      .then(() => render({ preservePosition: true }))
      .catch(() => undefined)
      .finally(() => {
        refreshInFlight = false;
      });
  }, 3000);
  window.addEventListener("pagehide", () => {
    window.clearInterval(refreshTimer);
    disposeSurface?.();
  }, { once: true });

  // -- Actions -------------------------------------------------------------

  async function handleAction(action, id, path) {
    if (action === "set-lens") {
      const lens = LENSES.includes(path) ? path : "review";
      if (state.lens !== lens) {
        state.lens = lens;
        state.pageFilterOpen = false;
        state.reviewMenuOpen = false;
        state.entering = true;
        render();
      }
      return;
    }

    switch (action) {
      case "choose-folder":
        await runAction("Living Wiki is ready.", async () => {
          const allowed = await msty.permissions?.ensure?.({
            permissions: ["files.read", "files.write"],
            reason: "Choose the folder for your wiki and source files.",
            openReview: true,
          });
          if (allowed && allowed.ok === false) {
            throw new Error("Review file access before choosing a folder.");
          }
          const picked = await msty.resources.pickFolder({ title: "Choose Living Wiki folder" });
          if (picked.cancelled || !picked.resources?.[0]) {
            notify("No folder selected.", "warning");
            return { silent: true };
          }
          await createProjectFromFolder(msty, picked.resources[0]);
          await refresh();
          state.lens = "review";
          state.entering = true;
        });
        break;
      case "refresh":
        await runAction("Up to date", refresh);
        break;
      case "update-now":
        state.reviewMenuOpen = false;
        await runAction(null, async () => {
          await startIngest(msty, { mode: "changed", source: "view", wikiId: currentWikiId() });
          await refresh();
        });
        break;
      case "update-all":
        await runAction(null, async () => {
          await startIngest(msty, { mode: "force", source: "view", wikiId: currentWikiId() });
          await refresh();
        });
        break;
      case "pause-update":
        await runAction(null, async () => {
          await pauseIngest(msty, currentWikiId());
          await refresh();
        });
        break;
      case "resume-update":
        await runAction(null, async () => {
          await resumeIngest(msty, currentWikiId());
          await refresh();
        });
        break;
      case "open-wiki":
        await runAction(null, async () => {
          await selectWiki(msty, id);
          state.selectedWikiId = id;
          state.showAllIssues = false;
          await refresh();
          state.lens = pickLandingLens(state.snapshot);
        });
        break;
      case "remove-wiki":
        await removeWikiFromList(id);
        break;
      case "open-wiki-review": {
        // Global review inbox row: select the wiki, then land on its Review lens.
        const wikiId = id || currentWikiId();
        await runAction(null, async () => {
          if (wikiId && wikiId !== currentWikiId()) {
            await selectWiki(msty, wikiId);
            state.selectedWikiId = wikiId;
            state.showAllIssues = false;
            await refresh();
          }
          state.lens = "review";
          state.entering = true;
        });
        break;
      }
      case "update-wiki":
        await runAction(null, async () => {
          await startIngest(msty, { mode: "changed", source: "view", wikiId: id });
          state.selectedWikiId = id || state.selectedWikiId;
          await refresh();
        });
        break;
      case "keep-updated":
        await openKeepUpdatedDraft(id);
        break;
      case "open-review":
        state.reviewMenuOpen = false;
        await openReviewDrawer(id);
        break;
      case "toggle-review-actions":
        state.reviewMenuOpen = !state.reviewMenuOpen;
        render();
        if (state.reviewMenuOpen) focusReviewMenuFirstItem();
        else focusReviewMenuButton();
        break;
      case "accept-all-reviews":
        state.reviewMenuOpen = false;
        await acceptAllReviews();
        break;
      case "reject-all-reviews":
        state.reviewMenuOpen = false;
        await rejectAllReviews();
        break;
      case "open-settings":
        await openSettingsDrawer();
        break;
      case "open-folder":
        await openWikiFolder();
        break;
      case "open-sources-folder":
        await openSourcesFolder();
        break;
      case "close":
        msty.surface?.close?.();
        break;
      case "run-checks":
        startHealthCheck(currentWikiId());
        break;
      case "repair-generated-links":
        await runAction(null, async () => {
          const wikiId = currentWikiId();
          const result = await repairGeneratedLinks(msty, { wikiId });
          await refreshHealth(wikiId);
          notify(
            result.repairedLinks
              ? `Cleaned ${result.repairedLinks} generated link${result.repairedLinks === 1 ? "" : "s"}.`
              : "No generated links needed cleanup.",
            "success",
          );
        });
        break;
      case "create-missing-page":
      case "remove-missing-link":
        await resolveHealthIssue(id, action === "create-missing-page" ? "create" : "remove");
        break;
      case "toggle-health-issues":
        state.showAllIssues = !state.showAllIssues;
        render();
        break;
      case "wiki":
        state.lens = "pages";
        state.pageFilterOpen = false;
        state.reviewMenuOpen = false;
        state.entering = true;
        render();
        break;
      case "activity":
        state.lens = "health";
        state.pageFilterOpen = false;
        state.reviewMenuOpen = false;
        state.entering = true;
        render();
        break;
      case "review":
        state.lens = "review";
        state.pageFilterOpen = false;
        state.reviewMenuOpen = false;
        state.entering = true;
        render();
        break;
      case "model-settings":
        await safe(() => msty.app?.openModelAssignments?.({ assignmentId: "living_wiki_writer" }), null);
        break;
      case "toggle-page":
        state.expandedPage = state.expandedPage === id ? null : id;
        render();
        break;
      case "toggle-page-filter":
        state.pageFilterOpen = !state.pageFilterOpen;
        render();
        if (state.pageFilterOpen) focusActivePageFilter();
        else focusPageFilterButton();
        break;
      case "filter-type":
        state.pageType = path || "all";
        state.pageFilterOpen = false;
        render();
        focusPageFilterButton();
        break;
      case "map-focus":
        state.mapFocusId = state.mapFocusId === id ? null : id;
        render();
        break;
      case "map-clear":
        state.mapFocusId = null;
        render();
        break;
      case "map-fit":
        resetMapViewport();
        updateMapViewport();
        break;
      case "map-zoom-in":
        zoomMap(1.18);
        break;
      case "map-zoom-out":
        zoomMap(0.84);
        break;
      case "clear-search":
        state.pageQuery = "";
        applyPageFilter();
        render();
        focusSearch();
        break;
      case "clear-sidebar-search":
        state.sidebarQuery = "";
        applySidebarFilter();
        render();
        focusSidebarSearch();
        break;
      case "copy-path":
        await copyText(path || id || "");
        break;
      case "reveal-wiki-file":
        await revealWikiFile(path || id || "");
        break;
      default:
        break;
    }
  }

  // Native drawer: the host renders a consistent, resizable drawer and mounts
  // drawer.js, which owns the review diff viewer / editor and the settings form.
  // The drawer resolves with an action; we refresh the workspace afterwards.
  async function openReviewDrawer(reviewId) {
    const review = pendingReviews().find((item) => item.id === reviewId);
    const request = withoutDrawerFooter({
      id: "living_wiki_review",
      kind: "drawer",
      title: review?.title || "Review proposed change",
      entry: "drawer.js",
      width: "wide",
      context: { mode: "review", reviewId, snapshot: state.snapshot },
    });
    await openDrawer(request, () => refresh());
  }

  async function acceptAllReviews() {
    const reviews = pendingReviews();
    if (!reviews.length) {
      notify("No proposed changes to accept.", "warning");
      return;
    }
    await runReviewBatch(reviews, "accepted", (review) => acceptReview(msty, review.id));
  }

  async function rejectAllReviews() {
    const reviews = pendingReviews();
    if (!reviews.length) {
      notify("No proposed changes to reject.", "warning");
      return;
    }
    if (typeof msty.ui?.confirm !== "function") {
      notify("Confirmation is not available here.", "warning");
      return;
    }
    const decision = await msty.ui.confirm({
      id: "living_wiki_reject_all_reviews",
      title: "Reject all proposed changes?",
      body: `Reject ${reviews.length} proposed change${reviews.length === 1 ? "" : "s"}. This does not change your wiki pages.`,
      confirmLabel: "Reject all",
      cancelLabel: "Cancel",
      tone: "danger",
    });
    if (!decision?.confirmed) return;
    await runReviewBatch(reviews, "rejected", (review) => rejectReview(msty, review.id));
  }

  async function runReviewBatch(reviews, verb, action) {
    await runAction(null, async () => {
      let completed = 0;
      const failures = [];
      for (const review of reviews) {
        try {
          await action(review);
          completed += 1;
        } catch (error) {
          failures.push(errorMessage(error));
        }
      }
      await refresh();
      state.lens = "review";
      if (failures.length) {
        notify(`${completed} ${verb}, ${failures.length} need review.`, "warning");
      } else {
        notify(`${completed} proposed change${completed === 1 ? "" : "s"} ${verb}.`, "success");
      }
      return { silent: true };
    });
  }

  async function openSettingsDrawer() {
    const request = withoutDrawerFooter({
      id: "living_wiki_settings",
      kind: "drawer",
      title: "Settings",
      entry: "drawer.js",
      width: "medium",
      context: { mode: "settings", snapshot: state.snapshot },
    });
    await openDrawer(request, () => refresh());
  }

  async function openWikiFolder() {
    const path = state.snapshot.project?.rootPath || "";
    if (!path) {
      notify("Choose a wiki folder first.", "warning");
      return;
    }
    if (typeof msty.app?.revealPath !== "function") {
      if (typeof msty.clipboard?.writeText === "function") {
        try {
          await msty.clipboard.writeText(path);
          notify("Folder path copied.", "warning");
        } catch {
          notify("Open folder isn't available here.", "warning");
        }
      } else {
        notify("Open folder isn't available here.", "warning");
      }
      return;
    }
    try {
      await msty.app.revealPath({ path });
    } catch (error) {
      notify(errorMessage(error), "error");
    }
  }

  function sourceFolderPath() {
    const project = state.snapshot.project || {};
    const rootPath = project.rootPath || "";
    const folderName = project.settings?.sourceFolder || "sources";
    return rootPath ? joinPath(rootPath, folderName) : "";
  }

  async function openSourcesFolder() {
    const path = sourceFolderPath();
    if (!path) {
      notify("Choose a wiki folder first.", "warning");
      return;
    }
    if (typeof msty.app?.revealPath !== "function") {
      if (typeof msty.clipboard?.writeText === "function") {
        try {
          await msty.clipboard.writeText(path);
          notify("Sources folder path copied.", "warning");
        } catch {
          notify("Open sources folder isn't available here.", "warning");
        }
      } else {
        notify("Open sources folder isn't available here.", "warning");
      }
      return;
    }
    try {
      await msty.app.revealPath({ path });
    } catch (error) {
      notify(errorMessage(error), "error");
    }
  }

  async function openDrawer(request, onClosed) {
    if (typeof msty.ui?.openDrawer !== "function") {
      try {
        fallbackDrawerEl?.remove();
        fallbackDrawerEl = document.createElement("section");
        fallbackDrawerEl.setAttribute("role", "dialog");
        fallbackDrawerEl.setAttribute("aria-label", request.title || "Living Wiki");
        fallbackDrawerEl.className = "lw-inline-drawer";
        root.append(fallbackDrawerEl);
        const drawerModule = await import("./drawer.js");
        await drawerModule.mount?.({
          root: fallbackDrawerEl,
          msty,
          context: request.context,
        });
      } catch (error) {
        notify(errorMessage(error), "error");
      }
      return;
    }
    try {
      state.busy = true;
      render();
      await msty.ui.openDrawer(request);
    } catch (error) {
      notify(errorMessage(error), "error");
    } finally {
      state.busy = false;
      await onClosed?.();
      render();
    }
  }

  async function runAction(successText, callback, options = {}) {
    if (state.busy) return;
    state.busy = true;
    render();
    let result;
    try {
      result = await callback();
    } catch (error) {
      notify(errorMessage(error), "error");
      state.busy = false;
      render();
      return;
    }
    state.busy = false;
    render();
    if (successText && !(result && result.silent)) notify(successText, "success");
  }

  async function refresh() {
    state.snapshot = await getViewSnapshot(msty);
    state.selectedWikiId = state.snapshot.selectedWikiId || state.snapshot.project?.wikiId || "";
    state.lint = state.lintByWikiId.get(state.selectedWikiId) || null;
  }

  function startHealthCheck(wikiId) {
    if (!wikiId || state.checkingWikiIds.has(wikiId)) return;
    state.checkingWikiIds.add(wikiId);
    state.lens = "health";
    state.showAllIssues = false;
    render();
    void lintWiki(msty, { wikiId })
      .then((result) => {
        state.lintByWikiId.set(wikiId, result);
        if (currentWikiId() === wikiId) state.lint = result;
        notify("Check finished.", "success");
      })
      .catch((error) => notify(errorMessage(error), "error"))
      .finally(() => {
        state.checkingWikiIds.delete(wikiId);
        render();
      });
  }

  async function refreshHealth(wikiId) {
    const result = await lintWiki(msty, { wikiId, semantic: false });
    state.lintByWikiId.set(wikiId, result);
    if (currentWikiId() === wikiId) state.lint = result;
    await refresh();
  }

  async function resolveHealthIssue(issueId, action) {
    const issue = activityIssues().find((item) => item.id === issueId);
    if (!issue || issue.kind !== "missing_link") return;
    await runAction(null, async () => {
      const wikiId = currentWikiId();
      await resolveMissingLink(msty, {
        wikiId,
        action,
        path: issue.path,
        rawLink: issue.rawLink,
      });
      await refreshHealth(wikiId);
      notify(action === "create" ? "Page created." : "Link removed.", "success");
    });
  }

  async function hydrateSnapshot() {
    try {
      await refresh();
    } catch {
      /* Keep the first-run workspace visible if hydration is unavailable. */
    } finally {
      state.hydrating = false;
      render();
    }
  }

  async function copyText(value) {
    if (!value) return;
    if (typeof msty.clipboard?.writeText !== "function") {
      notify("Copy isn't available here.", "warning");
      return;
    }
    try {
      await msty.clipboard.writeText(value);
      notify("Copied to clipboard.", "success");
    } catch {
      notify("Couldn't copy that.", "error");
    }
  }

  async function revealWikiFile(relativePath) {
    const rootPath = state.snapshot.project?.rootPath || "";
    const normalizedPath = normalizePagePath(relativePath);
    if (!rootPath || !normalizedPath || normalizedPath.split("/").includes("..")) {
      notify("That file location isn't available.", "warning");
      return;
    }
    if (typeof msty.app?.revealPath !== "function") {
      notify("Show in folder isn't available here.", "warning");
      return;
    }
    try {
      await msty.app.revealPath({ path: joinPath(rootPath, normalizedPath) });
    } catch (error) {
      notify(errorMessage(error), "error");
    }
  }

  async function openKeepUpdatedDraft(wikiId) {
    const wiki = wikiById(wikiId);
    if (!wiki?.available) {
      notify("Reconnect this wiki folder first.", "warning");
      return;
    }
    if (typeof msty.tasks?.openDraft !== "function") {
      notify("Open Tasks to set up updates.", "warning");
      return;
    }

    const sourceFolder = wiki.settings?.sourceFolder || "sources";
    const include = Array.isArray(wiki.automation?.include) && wiki.automation.include.length
      ? wiki.automation.include
      : ["**/*.md", "**/*.mdx", "**/*.txt", "**/*.pdf"];
    await runAction(null, async () => {
      await msty.tasks.openDraft({
        label: `Update ${wiki.name}`,
        workspacePath: wiki.rootPath,
        command: "livingWiki.ingestChangedFiles",
        commandTitle: "Update Living Wiki",
        arguments: {
          mode: "changed",
          wikiId: wiki.wikiId,
        },
        trigger: {
          kind: "folder.changed",
          folderPath: joinPath(wiki.rootPath, sourceFolder),
          folderName: sourceFolder,
          include,
          exclude: ["**/.DS_Store", "**/.msty/**"],
          changeKinds: ["created", "modified", "deleted", "renamed"],
          quietPeriodMs: 10000,
        },
      });
      notify("Task draft opened.", "success");
      return { silent: true };
    });
  }

  // -- Data selectors ------------------------------------------------------

  function wikiSummaries() {
    return Array.isArray(state.snapshot.wikis) ? state.snapshot.wikis : [];
  }

  function wikiById(wikiId) {
    return wikiSummaries().find((wiki) => wiki.wikiId === wikiId) || null;
  }

  function currentWikiId() {
    return state.selectedWikiId || state.snapshot.selectedWikiId || state.snapshot.project?.wikiId || "";
  }

  function currentRunState() {
    return state.snapshot.runState && typeof state.snapshot.runState === "object"
      ? state.snapshot.runState
      : { status: "idle" };
  }

  function runIsActive(runState = currentRunState()) {
    return runState.status === "running" || runState.status === "pausing";
  }

  function pendingReviews() {
    return (state.snapshot.reviewIndex?.reviews || [])
      .filter((review) => review.status === "pending")
      .map((review) => ({ ...review, changes: reviewChanges(review) }));
  }

  function wikiPages() {
    const pageIndex = state.snapshot.pageIndex?.pages || {};
    const pageEntries = state.snapshot.pageEntries || [];
    const byPath = new Map();

    for (const [relativePath, record] of Object.entries(pageIndex)) {
      const cleanPath = normalizePagePath(relativePath || record.path);
      if (!cleanPath) continue;
      byPath.set(cleanPath, {
        ...record,
        relativePath: cleanPath,
        title: text(record.title, titleFromPath(cleanPath)),
        type: text(record.type, pageTypeFromPath(cleanPath)),
        updatedAt: record.updatedAt || "",
        sourceRefs: Array.isArray(record.sourceRefs) ? record.sourceRefs : [],
      });
    }

    for (const entry of pageEntries) {
      const relativePath = normalizePagePath(entry.relativePath || entry.path || entry.name);
      if (!relativePath) continue;
      const record = pageIndex[relativePath] || {};
      const existing = byPath.get(relativePath) || {};
      byPath.set(relativePath, {
        ...entry,
        ...existing,
        relativePath,
        title: text(record.title, existing.title || titleFromPath(entry.name || relativePath)),
        type: text(record.type, existing.type || pageTypeFromPath(relativePath)),
        updatedAt: record.updatedAt || existing.updatedAt || entry.modifiedAt || "",
        sourceRefs: Array.isArray(record.sourceRefs) ? record.sourceRefs : existing.sourceRefs || [],
      });
    }

    return Array.from(byPath.values()).sort((left, right) =>
      left.relativePath.localeCompare(right.relativePath),
    );
  }

  function wikiHealth() {
    if (state.healthCache) return state.healthCache;
    const pages = wikiPages();
    const reviews = pendingReviews();
    const sourceIndex = state.snapshot.sourceIndex?.sources || {};
    const issues = [];
    const noSourcePages = pages.filter((page) => !isSystemWikiPage(page) && !page.sourceRefs?.length);
    const isolatedPages = pages.filter((page) => {
      if (isSystemWikiPage(page)) return false;
      const incoming = Array.isArray(page.incomingLinks) ? page.incomingLinks.length : 0;
      const outgoing = Array.isArray(page.outgoingLinks) ? page.outgoingLinks.length : 0;
      return incoming + outgoing === 0;
    });
    const staleReviews = reviews.filter((review) => daysSince(review.created || review.createdAt) >= 14);
    const unlinkedSources = Object.values(sourceIndex).filter((source) => !(source.linkedPages || []).length);

    if (reviews.length) {
      issues.push({
        tone: "warning",
        title: `${reviews.length} update${reviews.length === 1 ? "" : "s"} waiting`,
        detail: "Review proposed changes before the wiki drifts from your sources.",
      });
    }
    if (noSourcePages.length) {
      issues.push({
        tone: "info",
        title: `${noSourcePages.length} page${noSourcePages.length === 1 ? "" : "s"} without sources`,
        detail: "Pages are more trustworthy when they point back to source files.",
        path: noSourcePages[0].relativePath,
      });
    }
    if (isolatedPages.length) {
      issues.push({
        tone: "info",
        title: `${isolatedPages.length} isolated page${isolatedPages.length === 1 ? "" : "s"}`,
        detail: "Add links or merge pages so related ideas stay connected.",
        path: isolatedPages[0].relativePath,
      });
    }
    if (staleReviews.length) {
      issues.push({
        tone: "warning",
        title: `${staleReviews.length} stale review${staleReviews.length === 1 ? "" : "s"}`,
        detail: "Old proposals get harder to trust as source files keep changing.",
      });
    }
    if (unlinkedSources.length) {
      issues.push({
        tone: "info",
        title: `${unlinkedSources.length} source${unlinkedSources.length === 1 ? "" : "s"} not reflected`,
        detail: "Run an update or review pending changes so source facts reach the wiki.",
        path: unlinkedSources[0].path,
      });
    }

    return (state.healthCache = {
      issues,
      summary: issues.length
        ? "A few things to tidy up before the wiki feels current."
        : "No maintenance issues found.",
    });
  }

  function isSystemWikiPage(page) {
    const relativePath = normalizePagePath(page.relativePath || page.path);
    const project = state.snapshot.project || {};
    const settings = project.settings || {};
    const wikiFolder = normalizePagePath(settings.wikiFolder || "wiki");
    const schemaPath = normalizePagePath(settings.schemaPath || `${wikiFolder}/schema.md`);
    const relativeInWiki = wikiFolder && relativePath.startsWith(`${wikiFolder}/`)
      ? relativePath.slice(wikiFolder.length + 1)
      : relativePath;
    const type = page.type || pageTypeFromPath(relativePath);
    return (
      ["index", "overview", "log", "source"].includes(type) ||
      relativePath === schemaPath ||
      relativeInWiki === "schema.md"
    );
  }

  function activityIssues() {
    if (state.lint) return state.lint.issues || [];
    return wikiHealth().issues;
  }

  function checkSummary() {
    if (state.checkingWikiIds.has(currentWikiId())) return "Checking pages, sources, and links. You can keep using Living Wiki.";
    if (!state.lint) return "Look for missing sources, stale reviews, and weak links.";
    const count = state.lint.issues?.length || 0;
    return count ? `${count} item${count === 1 ? "" : "s"} to look at.` : "Everything checks out.";
  }

  // -- Render --------------------------------------------------------------

  function render(options = {}) {
    const preservePosition = options.preservePosition === true && !state.entering;
    const renderPosition = preservePosition ? captureRenderPosition() : null;
    state.healthCache = null;
    const project = state.snapshot.project || {};
    applySidebarWidth();
    appEl.innerHTML = project.rootPath
      ? workspaceHtml()
      : state.hydrating
        ? loadingHtml()
        : firstRunHtml();
    appEl.toggleAttribute("data-busy", state.busy);
    appEl.toggleAttribute("data-processing", runIsActive());
    appEl.dataset.lens = state.lens;
    if (project.rootPath && state.lens === "pages") applyPageFilter();
    if (project.rootPath && state.lens === "map") updateMapViewport();
    applySidebarWidth();
    if (renderPosition) restoreRenderPosition(renderPosition);
    state.entering = false;
  }

  function captureRenderPosition() {
    const activeElement = document.activeElement;
    const focusedSearch = activeElement?.matches?.("[data-search-pages], [data-search-sidebar]")
      ? {
          kind: activeElement.dataset.searchPages !== undefined ? "pages" : "sidebar",
          start: activeElement.selectionStart,
          end: activeElement.selectionEnd,
        }
      : null;
    return {
      lensScrollTop: appEl.querySelector(".lw-pane__lens")?.scrollTop || 0,
      sidebarScrollTop: appEl.querySelector(".lw-side__nav")?.scrollTop || 0,
      windowScrollX: window.scrollX || 0,
      windowScrollY: window.scrollY || 0,
      focusedSearch,
    };
  }

  function restoreRenderPosition(position) {
    const lens = appEl.querySelector(".lw-pane__lens");
    const sidebar = appEl.querySelector(".lw-side__nav");
    if (lens) lens.scrollTop = position.lensScrollTop;
    if (sidebar) sidebar.scrollTop = position.sidebarScrollTop;
    if (position.windowScrollX || position.windowScrollY) {
      window.scrollTo(position.windowScrollX, position.windowScrollY);
    }
    if (!position.focusedSearch) return;
    const selector = position.focusedSearch.kind === "pages" ? "[data-search-pages]" : "[data-search-sidebar]";
    const input = appEl.querySelector(selector);
    input?.focus?.({ preventScroll: true });
    if (typeof input?.setSelectionRange === "function") {
      input.setSelectionRange(position.focusedSearch.start, position.focusedSearch.end);
    }
  }

  function sidebarMaxWidth() {
    const shellWidth = appEl.getBoundingClientRect?.().width || window.innerWidth || 1200;
    return Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, Math.floor(shellWidth * 0.45)));
  }

  function setSidebarWidth(width, options = {}) {
    if (options.user) state.sidebarWidthTouched = true;
    state.sidebarWidth = clampSidebarWidth(width, sidebarMaxWidth());
    applySidebarWidth();
    if (options.persist) void saveSidebarWidth(msty, state.sidebarWidth);
  }

  function applySidebarWidth() {
    const width = clampSidebarWidth(state.sidebarWidth, sidebarMaxWidth());
    state.sidebarWidth = width;
    appEl.style.setProperty("--lw-side-w", `${width}px`);
    appEl.querySelectorAll("[data-sidebar-resize]").forEach((node) => {
      node.setAttribute("aria-valuenow", String(width));
      node.setAttribute("aria-valuemin", String(MIN_SIDEBAR_WIDTH));
      node.setAttribute("aria-valuemax", String(sidebarMaxWidth()));
    });
  }

  function workspaceHtml() {
    return `
      <div class="lw-shell">
        ${sidebarHtml()}
        <main class="lw-pane" id="lw-main" tabindex="-1">
          <div class="lw-progress" aria-hidden="true"><span></span></div>
          ${paneHeaderHtml()}
          <div class="lw-pane__body${state.entering ? " is-enter" : ""}">
            <nav class="lw-lensbar" role="tablist" aria-label="Wiki view">
              ${lensButton("review", "Review", pendingReviews().length)}
              ${lensButton("pages", "Pages", wikiPages().length)}
              ${lensButton("map", "Map")}
              ${lensButton("health", "Health")}
            </nav>
            <div class="lw-pane__lens" role="tabpanel" aria-label="${escapeHtml(LENS_LABELS[state.lens] || "Wiki")}">
              ${lensHtml()}
            </div>
          </div>
        </main>
      </div>
    `;
  }

  function mapViewport() {
    state.mapViewport ||= { x: 0, y: 0, scale: 1 };
    return state.mapViewport;
  }

  function resetMapViewport() {
    state.mapViewport = { x: 0, y: 0, scale: 1 };
  }

  function zoomMap(factor, origin = { x: MAP_VIEW_W / 2, y: MAP_VIEW_H / 2 }) {
    const view = mapViewport();
    const previous = view.scale || 1;
    const next = Math.min(2.8, Math.max(0.55, previous * factor));
    if (Math.abs(next - previous) < 0.001) return;
    view.x = origin.x - ((origin.x - view.x) / previous) * next;
    view.y = origin.y - ((origin.y - view.y) / previous) * next;
    view.scale = next;
    updateMapViewport();
  }

  function updateMapViewport() {
    const viewport = appEl.querySelector("[data-map-viewport]");
    if (!viewport) return;
    const view = mapViewport();
    viewport.setAttribute(
      "transform",
      `translate(${view.x.toFixed(1)} ${view.y.toFixed(1)}) scale(${view.scale.toFixed(3)})`,
    );
    appEl.querySelectorAll("[data-map-zoom]").forEach((node) => {
      node.textContent = `${Math.round(view.scale * 100)}%`;
    });
  }

  // Map the shared landing-view heuristic onto a lens. Pending reviews → Review;
  // pages exist → Pages; else Review (the workspace's natural home).
  function pickLandingLens(snapshot) {
    const view = pickLandingView(snapshot);
    if (view === "wiki") return "pages";
    return "review";
  }

  function lensHtml() {
    if (state.lens === "pages") return wikiViewHtml();
    if (state.lens === "map") return mapViewHtml();
    if (state.lens === "health") return activityViewHtml();
    return reviewViewHtml();
  }

  function lensButton(lens, label, count) {
    const active = state.lens === lens;
    const countText = count ? `<span class="lw-lensbar__count">${escapeHtml(String(count))}</span>` : "";
    return `<button class="lw-lensbar__btn${active ? " is-active" : ""}" type="button" role="tab" aria-selected="${active}" tabindex="${active ? 0 : -1}" data-action="set-lens" data-path="${lens}">${icon(lensIcon(lens))}<span class="lw-lensbar__label">${escapeHtml(label)}</span>${countText}</button>`;
  }

  function lensIcon(lens) {
    if (lens === "pages") return "book";
    if (lens === "map") return "network";
    if (lens === "health") return "shield";
    return "check-circle";
  }

  // Scoped, calm main-pane header. The sidebar switches wikis; this header keeps
  // the active wiki's identity and primary work action visible.
  function paneHeaderHtml() {
    const project = state.snapshot.project || {};
    const lastRun = state.snapshot.runHistory?.[0] || project.lastRun;
    const runState = currentRunState();
    const fullPath = project.rootPath || "";
    const folderLabel = baseName(fullPath) || project.name || "Wiki folder";
    const sourceCount = Array.isArray(state.snapshot.sourceEntries)
      ? state.snapshot.sourceEntries.length
      : Object.keys(state.snapshot.sourceIndex?.sources || {}).length;
    const health = wikiHealth();
    const healthTone = runIsActive(runState) || runState.status === "paused"
      ? "info"
      : health.issues.some((i) => i.tone === "warning")
        ? "warn"
        : health.issues.length
          ? "info"
          : "ok";
    const statusLabel = runState.status === "running"
      ? "Updating"
      : runState.status === "pausing"
        ? "Pausing"
        : runState.status === "paused"
          ? "Paused"
          : healthTone === "ok"
            ? "Ready"
            : healthTone === "warn"
              ? "Needs review"
              : "Review";
    const meta = [
      `${sourceCount} source${sourceCount === 1 ? "" : "s"}`,
      runIsActive(runState)
        ? runState.detail
        : lastRun
          ? `Updated ${relativeTime(lastRun.completedAt || lastRun.startedAt)}`
          : "",
    ].filter(Boolean);
    return `
      <header class="lw-pane__head">
        <div class="lw-pane__id">
          <span class="lw-logo" aria-hidden="true">${icon("book")}</span>
          <div class="lw-pane__titles">
            <div class="lw-pane__title-row">
              <h1>${escapeHtml(project.name || "Selected wiki")}</h1>
              <span class="lw-health lw-health--${healthTone}" title="${escapeHtml(runState.detail || health.summary)}"><span class="lw-health__dot"></span><span class="lw-health__label">${escapeHtml(statusLabel)}</span></span>
            </div>
            <div class="lw-pane__meta">
              <span class="lw-pane__folder" title="${escapeHtml(fullPath)}">${icon("folder")}<span>${escapeHtml(folderLabel)}</span></span>
              <button class="btn btn--ghost btn--icon btn--sm lw-pane__folder-open" type="button" data-action="open-folder" title="Open folder" aria-label="Open folder" ${disabled(!fullPath)}>${icon("external")}</button>
              ${meta.map((item) => `<span>${escapeHtml(item)}</span>`).join(`<span class="lw-dot-sep" aria-hidden="true"></span>`)}
              ${preferenceChipsHtml(project)}
            </div>
          </div>
        </div>
        <div class="lw-pane__actions">
          ${updateControlHtml(runState)}
          <button class="btn btn--ghost btn--icon btn--sm" type="button" data-action="keep-updated" data-id="${escapeHtml(project.wikiId || currentWikiId())}" title="Keep updated" aria-label="Keep updated" ${disabled()}>${icon("refresh")}</button>
          <button class="btn btn--ghost btn--icon btn--sm" type="button" data-action="open-settings" title="Settings" aria-label="Settings" ${disabled()}>${icon("gear")}</button>
        </div>
      </header>
    `;
  }

  function updateControlHtml(runState = currentRunState()) {
    if (runState.status === "running") {
      return `<button class="btn btn--secondary btn--sm" type="button" data-action="pause-update" ${disabled()}>${icon("pause")} Pause</button>`;
    }
    if (runState.status === "pausing") {
      return `<button class="btn btn--secondary btn--sm" type="button" disabled><span class="lw-spin" aria-hidden="true"></span> Pausing</button>`;
    }
    if (
      runState.status === "paused"
      || (runState.status === "failed" && Array.isArray(runState.remainingSources) && runState.remainingSources.length > 0)
    ) {
      return `<button class="btn btn--primary btn--sm" type="button" data-action="resume-update" ${disabled()}>${icon("play")} Resume</button>`;
    }
    return `<button class="btn btn--secondary btn--sm" type="button" data-action="update-now" ${disabled()}>${icon("sync")} Update now</button>`;
  }

  // -- Sidebar -------------------------------------------------------------

  function sidebarHtml() {
    const wikis = wikiSummaries();
    const totalReviews = wikis.reduce((sum, wiki) => sum + (wiki.reviewCount || 0), 0);
    return `
      <aside class="lw-side" aria-label="Living Wiki navigation">
        <div class="lw-side__top">
          <button class="btn btn--primary lw-side__new" type="button" data-action="choose-folder" ${disabled()}>${icon("plus-circle")} New wiki</button>

          <div class="lw-search lw-side__search">
            ${icon("search")}
            <input type="search" data-search-sidebar placeholder="Search wikis" aria-label="Search wikis" value="${escapeHtml(state.sidebarQuery)}" />
            ${state.sidebarQuery ? `<button class="lw-search__clear" type="button" data-action="clear-sidebar-search" aria-label="Clear search">${icon("x")}</button>` : ""}
          </div>
        </div>

        <div class="lw-side__nav">
          ${reviewInboxHtml(wikis, totalReviews)}

          <div class="lw-side__group">
            <div class="lw-side__group-head"><span>Wikis</span><span class="lw-side__count">${wikis.length}</span></div>
            <div class="lw-side__list" data-wikis-list>
              ${wikis.length ? filteredWikis(wikis).map(sidebarWikiRowHtml).join("") : `<p class="lw-side__empty">No wikis yet. ${disabled() ? "" : `<button class="lw-side__link" type="button" data-action="choose-folder">Choose a folder</button>`} to start.</p>`}
            </div>
          </div>
        </div>
        <div
          class="lw-side__resize"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize sidebar"
          aria-valuemin="${MIN_SIDEBAR_WIDTH}"
          aria-valuemax="${sidebarMaxWidth()}"
          aria-valuenow="${state.sidebarWidth}"
          tabindex="0"
          data-sidebar-resize
        ><span aria-hidden="true"></span></div>
      </aside>
    `;
  }

  function reviewInboxHtml(wikis, totalReviews) {
    const withReviews = wikis.filter((wiki) => wiki.reviewCount > 0);
    if (!withReviews.length) return "";
    return `
      <div class="lw-side__group">
        <div class="lw-side__group-head"><span>Review</span><span class="lw-side__count">${totalReviews}</span></div>
        <div class="lw-side__list">
          ${withReviews.map((wiki) => sidebarReviewRowHtml(wiki)).join("")}
        </div>
      </div>
    `;
  }

  function sidebarReviewRowHtml(wiki) {
    const isActive = wiki.wikiId === currentWikiId();
    const hint = isActive
      ? reviewHintForActiveWiki()
      : `${wiki.reviewCount} update${wiki.reviewCount === 1 ? "" : "s"} waiting`;
    return `
      <button class="lw-side__row lw-side__row--review${isActive ? " is-active" : ""}" type="button" data-action="open-wiki-review" data-id="${escapeHtml(wiki.wikiId)}" ${disabled(!wiki.available)}>
        <span class="lw-side__row-icon lw-tone--warning" aria-hidden="true">${icon("sprout")}</span>
        <span class="lw-side__row-main">
          <span class="lw-side__row-title">${escapeHtml(wiki.name)}</span>
          <span class="lw-side__row-sub">${escapeHtml(hint)}</span>
        </span>
        <span class="lw-side__badge lw-side__badge--warn">+${wiki.reviewCount}</span>
      </button>
    `;
  }

  function reviewHintForActiveWiki() {
    const reviews = pendingReviews();
    const first = reviews[0];
    if (!first) return "No reviews";
    const reason = text(first.reason, reviewChangeSummary(first.changes));
    return snippet(reason, 48);
  }

  function sidebarWikiRowHtml(wiki) {
    const active = wiki.wikiId === currentWikiId();
    const wikiRun = active ? currentRunState() : wiki.runState || {};
    const processing = runIsActive(wikiRun);
    const paused = wikiRun.status === "paused";
    const tone = wiki.available && !paused ? "ok" : "warn";
    const pageCount = active ? wikiPages().length : wiki.pageCount || 0;
    const sourceCount = active
      ? Array.isArray(state.snapshot.sourceEntries)
        ? state.snapshot.sourceEntries.length
        : Object.keys(state.snapshot.sourceIndex?.sources || {}).length
      : wiki.sourceCount || 0;
    const sub = !wiki.available
      ? "Needs folder"
      : processing
        ? wikiRun.status === "pausing"
          ? "Pausing after this source"
          : processingPhaseLabel(wikiRun, sourceCount)
        : paused
          ? "Update paused"
          : `${pageCount} page${pageCount === 1 ? "" : "s"} · ${sourceCount} source${sourceCount === 1 ? "" : "s"}`;
    return `
      <div class="lw-side__row-wrap${active ? " is-active" : ""}${wiki.available ? "" : " is-stale"}" title="${escapeHtml(wiki.rootPath || wiki.name)}">
        <button class="lw-side__row" type="button" data-action="open-wiki" data-id="${escapeHtml(wiki.wikiId)}" ${disabled(!wiki.available)} title="${escapeHtml(wiki.rootPath || wiki.name)}">
          <span class="lw-side__row-icon lw-side__row-icon--${tone}${processing ? " lw-side__row-icon--processing" : ""}" aria-hidden="true">${icon(processing ? "sync" : wiki.available ? "book" : "alert")}</span>
          <span class="lw-side__row-main">
            <span class="lw-side__row-title">${escapeHtml(wiki.name)}</span>
            <span class="lw-side__row-sub">${escapeHtml(sub)}</span>
          </span>
          ${wiki.reviewCount ? `<span class="lw-side__badge">${wiki.reviewCount}</span>` : ""}
          ${!wiki.available ? `<span class="lw-side__row-action" data-action="choose-folder">${icon("refresh")}</span>` : ""}
        </button>
        <button class="lw-side__remove" type="button" data-action="remove-wiki" data-id="${escapeHtml(wiki.wikiId)}" title="Remove from Living Wiki" aria-label="Remove ${escapeHtml(wiki.name)} from Living Wiki" ${disabled()}>${icon("x")}</button>
      </div>
    `;
  }

  async function removeWikiFromList(wikiId) {
    const wiki = wikiById(wikiId);
    const name = wiki?.name || "this wiki";
    if (typeof msty.ui?.confirm === "function") {
      const decision = await msty.ui.confirm({
        id: "living_wiki_remove_wiki",
        title: "Remove from Living Wiki?",
        body: `Remove ${name} from the Living Wiki list. This does not delete the folder or any wiki files.`,
        confirmLabel: "Remove from list",
        cancelLabel: "Cancel",
        tone: "danger",
      }).catch(() => null);
      if (!decision?.confirmed) return;
    }
    await runAction("Wiki removed from Living Wiki.", async () => {
      await removeWiki(msty, wikiId);
      await refresh();
      state.selectedWikiId = state.snapshot.selectedWikiId || state.snapshot.project?.wikiId || "";
      state.lens = state.snapshot.project?.rootPath ? pickLandingLens(state.snapshot) : "review";
    });
  }

  function preferenceChipsHtml(wiki, options = {}) {
    const chips = [];
    const sensitivity = wiki?.sensitivity || "normal";
    const chatVisibility = wiki?.chatVisibility || "available";
    const compact = options.compact ? " lw-status-chip--compact" : "";

    if (sensitivity !== "normal") {
      chips.push(statusChip(sensitivityLabel(sensitivity), sensitivityTone(sensitivity), "shield", compact));
    }
    if (chatVisibility !== "available") {
      chips.push(
        statusChip(
          chatVisibilityLabel(chatVisibility),
          chatVisibilityTone(chatVisibility),
          chatVisibility === "never" ? "eye-off" : "eye",
          compact,
        ),
      );
    }
    return chips.join("");
  }

  function statusChip(label, tone, iconName, extraClass = "") {
    return `<span class="lw-status-chip lw-status-chip--${escapeHtml(tone)}${extraClass}">${icon(iconName)}<span>${escapeHtml(label)}</span></span>`;
  }

  function sensitivityLabel(value) {
    if (value === "restricted") return "Restricted";
    if (value === "sensitive") return "Sensitive";
    return "Normal";
  }

  function sensitivityTone(value) {
    if (value === "restricted") return "danger";
    if (value === "sensitive") return "warning";
    return "success";
  }

  function chatVisibilityLabel(value) {
    if (value === "never") return "Hidden";
    if (value === "ask") return "Ask first";
    return "Shown";
  }

  function chatVisibilityTone(value) {
    if (value === "never") return "danger";
    if (value === "ask") return "warning";
    return "success";
  }

  function filteredWikis(wikis) {
    const query = state.sidebarQuery.trim().toLowerCase();
    if (!query) return wikis;
    return wikis.filter((wiki) =>
      String(wiki.name || "").toLowerCase().includes(query) ||
      String(wiki.rootPath || "").toLowerCase().includes(query),
    );
  }

  function applySidebarFilter() {
    const list = appEl.querySelector("[data-wikis-list]");
    if (!list) return;
    const query = state.sidebarQuery.trim().toLowerCase();
    if (!query) {
      list.querySelectorAll(".lw-side__row-wrap").forEach((row) => row.classList.remove("is-hidden"));
      return;
    }
    list.querySelectorAll(".lw-side__row-wrap").forEach((row) => {
      const haystack = (row.getAttribute("title") || row.textContent || "").toLowerCase();
      row.classList.toggle("is-hidden", !haystack.includes(query));
    });
    toggleSidebarEmpty(list);
  }

  function toggleSidebarEmpty(list) {
    const hasVisible = [...list.querySelectorAll(".lw-side__row-wrap")].some((row) => !row.classList.contains("is-hidden"));
    let empty = list.querySelector(".lw-side__no-match");
    if (hasVisible) {
      empty?.remove();
      return;
    }
    if (!empty) {
      empty = document.createElement("p");
      empty.className = "lw-side__empty lw-side__no-match";
      empty.textContent = "No wikis match your search.";
      list.append(empty);
    }
  }

  function focusSidebarSearch() {
    requestAnimationFrame(() => appEl.querySelector("[data-search-sidebar]")?.focus?.());
  }

  // -- Review view ---------------------------------------------------------

  function reviewViewHtml() {
    const reviews = pendingReviews();
    const runPanel = processingPanelHtml();
    if (!reviews.length) return runPanel || upToDateHtml();
    return `
      ${runPanel}
      <section class="lw-section">
        <div class="lw-section__head">
          <div>
            <h2>Proposed changes</h2>
            <p class="lw-section__sub">${escapeHtml(reviewIntro(reviews.length))}</p>
          </div>
          <div class="lw-section__head-actions">
            ${reviewActionsMenuHtml(reviews.length)}
          </div>
        </div>
        <div class="lw-queue">
          ${reviews.map((review, index) => reviewCardHtml(review, index)).join("")}
        </div>
      </section>
    `;
  }

  function processingPanelHtml() {
    const runState = currentRunState();
    if (!runIsActive(runState) && runState.status !== "paused") return "";
    const paused = runState.status === "paused";
    const pausing = runState.status === "pausing";
    const total = Math.max(0, Number(runState.queuedSources) || 0);
    const completed = Math.max(0, Number(runState.completedSources) || 0);
    const percent = Math.round(Math.max(0, Math.min(1, Number(runState.progress) || 0)) * 100);
    const activeProgress = !paused && !pausing;
    const title = paused ? "Update paused" : pausing ? "Pausing after this source" : "Updating your wiki";
    const body = paused
      ? "Continue when you're ready. Completed source work has already been saved."
      : text(runState.detail, "Reviewing source files");
    return `
      <section class="lw-status-panel lw-processing-panel" aria-live="polite">
        <div class="lw-status-panel__main">
          <span class="lw-empty-panel__icon${paused ? "" : " is-processing"}" aria-hidden="true">${icon(paused ? "pause" : "sync")}</span>
          <div>
            <h2>${escapeHtml(title)}</h2>
            <p>${escapeHtml(body)}</p>
          </div>
        </div>
        <div class="lw-run-progress${activeProgress ? " is-working" : ""}" role="progressbar" aria-label="Wiki update progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}"><span style="width:${percent}%"></span></div>
        <div class="lw-processing-panel__meta">
          <span>${escapeHtml(processingPhaseLabel(runState, total))}</span>
          <span>${percent}% complete</span>
          ${runState.lastCompletedSource?.path ? `<span>Last saved: ${escapeHtml(baseName(runState.lastCompletedSource.path))}</span>` : ""}
        </div>
        <div class="lw-status-panel__actions">
          ${updateControlHtml(runState)}
          <button class="btn" type="button" data-action="open-sources-folder">${icon("folder")} Open sources folder</button>
        </div>
      </section>
    `;
  }

  function processingPhaseLabel(runState, fallbackTotal = 0) {
    const total = Math.max(0, Number(runState.queuedSources) || Number(fallbackTotal) || 0);
    const read = Math.min(total, Math.max(0, Number(runState.readSources) || 0));
    const summarized = Math.min(total, Math.max(0, Number(runState.summarizedSources) || 0));
    const completed = Math.min(total, Math.max(0, Number(runState.completedSources) || 0));
    if (runState.phase === "reading") return `${read} of ${total} source${total === 1 ? "" : "s"} read`;
    if (runState.phase === "summarizing") return `${summarized} of ${total} source${total === 1 ? "" : "s"} summarized`;
    if (runState.phase === "saving") return "Finishing wiki update";
    return `${completed} of ${total} source${total === 1 ? "" : "s"} added`;
  }

  function upToDateHtml() {
    const lastRun = state.snapshot.runHistory?.[0] || state.snapshot.project.lastRun;
    const started = Boolean(lastRun) || wikiPages().length > 0;
    if (!started) {
      return `
        <section class="lw-empty-panel">
          <span class="lw-empty-panel__icon" aria-hidden="true">${icon("sync")}</span>
          <h2>Run the first update</h2>
          <p>Living Wiki will prepare pages from this folder and hold changes for review.</p>
          <div class="lw-empty-panel__actions">
            <button class="btn btn--primary" type="button" data-action="update-now" ${disabled()}>${icon("sync")} Update now</button>
            <button class="btn" type="button" data-action="open-settings">Settings</button>
          </div>
        </section>
      `;
    }
    const health = wikiHealth();
    const pages = wikiPages();
    const indexedSources = Object.values(state.snapshot.sourceIndex?.sources || {});
    const sourceCount = Array.isArray(state.snapshot.sourceEntries)
      ? state.snapshot.sourceEntries.length
      : indexedSources.length;
    const hasSources = sourceCount > 0;
    const statusTitle = hasSources ? "Up to date" : "No source files yet";
    const statusBody = hasSources
      ? lastRun?.summary || "New facts from your source files will appear here for review."
      : "Add notes, text files, or PDFs to the sources folder, then run Update.";
    return `
      <div class="lw-status-stack">
        <section class="lw-status-panel">
          <div class="lw-status-panel__main">
            <span class="lw-empty-panel__icon" aria-hidden="true">${icon("check")}</span>
            <div>
              <h2>${escapeHtml(statusTitle)}</h2>
              <p>${escapeHtml(statusBody)}</p>
            </div>
          </div>
          <div class="lw-status-panel__stats">
            ${statusStat(pages.length, pages.length === 1 ? "page" : "pages")}
            ${statusStat(sourceCount, sourceCount === 1 ? "source" : "sources")}
            ${statusStat(reviewsCount(), reviewsCount() === 1 ? "in review" : "in review", "review")}
          </div>
          <div class="lw-status-panel__actions">
            ${
              hasSources
                ? `<button class="btn" type="button" data-action="wiki">Browse wiki</button>`
                : `<button class="btn btn--primary" type="button" data-action="open-sources-folder">${icon("folder")} Open sources folder</button>
                   <button class="btn" type="button" data-action="update-now" ${disabled()}>${icon("sync")} Update now</button>`
            }
          </div>
        </section>
        ${
          health.issues.length
            ? `<section class="lw-card lw-suggest">
                 <div class="lw-card__head">
                   <h3>Worth a look</h3>
                   <button class="btn btn--quiet btn--sm" type="button" data-action="activity">Open health ${icon("arrow-right")}</button>
                 </div>
                 <div class="lw-issues">${health.issues.slice(0, 2).map(issueRowHtml).join("")}</div>
               </section>`
            : ""
        }
      </div>
    `;
  }

  function reviewsCount() {
    return pendingReviews().length;
  }

  function statusStat(value, label, kind) {
    return `<span class="lw-status-stat"><span class="lw-status-stat__num">${value}</span><span class="lw-status-stat__label">${escapeHtml(label)}${kind ? `<span class="lw-status-stat__dot lw-status-stat__dot--${kind}"></span>` : ""}</span></span>`;
  }

  function reviewCardHtml(review, index) {
    const changes = review.changes || [];
    const created = changes.filter((c) => !c.beforeMarkdown).length;
    const updated = changes.length - created;
    const sources = uniquePaths((review.sourceRefs || []).map((source) => source.path));
    const kind = reviewKind(review, changes);
    const confidence = String(review.confidence || "").toLowerCase();
    return `
      <button class="lw-rev" type="button" data-action="open-review" data-id="${escapeHtml(review.id)}" style="--i:${index}">
        <span class="lw-rev__icon lw-rev__icon--${kind}" aria-hidden="true">${icon(reviewKindIcon(kind))}</span>
        <span class="lw-rev__main">
          <span class="lw-rev__title">${escapeHtml(reviewCardTitle(created, updated, changes))}</span>
          <span class="lw-rev__reason">${escapeHtml(reviewCardSource(review, sources) || review.reason || "Ready for review")}</span>
          <span class="lw-rev__chips">
            ${created ? chip(`${created} new`, "new") : ""}
            ${updated ? chip(`${updated} updated`, "update") : ""}
            ${review.conflict ? `<span class="lw-chip lw-chip--warn">${icon("alert")} Regenerate needed</span>` : ""}
          </span>
        </span>
        <span class="lw-rev__side">
          ${confidence === "low" ? confidencePill(review.confidence) : ""}
          <span class="lw-rev__go" aria-hidden="true">${icon("chevron-right")}</span>
        </span>
      </button>
    `;
  }

  function reviewCardTitle(created, updated, changes) {
    const total = changes.length;
    if (created && !updated) return `${created} new wiki page${created === 1 ? "" : "s"}`;
    if (updated && !created) return `${updated} wiki page update${updated === 1 ? "" : "s"}`;
    if (total) return `${total} wiki page updates`;
    return "Wiki update";
  }

  function reviewCardSource(review, sources) {
    const title = String(review.title || "")
      .replace(/^review changes from\s+/i, "")
      .trim();
    if (title && !/^wiki update$/i.test(title)) return title;
    if (sources.length === 1) return baseName(sources[0]);
    if (sources.length > 1) return `${sources.length} sources`;
    return "";
  }

  // -- Map view (connection graph) -----------------------------------------

  function mapViewHtml() {
    const pages = wikiPages();
    if (pages.length < 2) {
      return `
        <section class="lw-section">
          ${sectionHead("Map", "See how your pages connect.")}
          ${emptyHtml("network", "No connections yet", "As pages reference each other with [[links]], they grow into a connected graph you can explore here. Run an update to grow your wiki first.", "Update now", "update-now")}
        </section>
      `;
    }
    const graph = buildPageGraph(pages);
    if (!graph.edges.length) {
      return `
        <section class="lw-section">
          ${sectionHead("Map", `${pages.length} pages, no links yet`)}
          <div class="lw-graph-empty">
            ${emptyHtml("sprout", "Ready to branch out", "Your pages are not connected yet. Add links between related pages, or run an update so Living Wiki can connect them.", "Update now", "update-now")}
          </div>
        </section>
      `;
    }
    const layout = layoutGraph(graph);
    const byId = new Map(layout.nodes.map((node) => [node.id, node]));
    const neighbors = new Map();
    const incoming = new Map(layout.nodes.map((node) => [node.id, 0]));
    const outgoing = new Map(layout.nodes.map((node) => [node.id, 0]));
    for (const edge of layout.edges) {
      if (!neighbors.has(edge.from)) neighbors.set(edge.from, new Set());
      if (!neighbors.has(edge.to)) neighbors.set(edge.to, new Set());
      neighbors.get(edge.from).add(edge.to);
      neighbors.get(edge.to).add(edge.from);
      outgoing.set(edge.from, (outgoing.get(edge.from) || 0) + 1);
      incoming.set(edge.to, (incoming.get(edge.to) || 0) + 1);
    }
    const focusId = state.mapFocusId;
    const focus = focusId ? byId.get(focusId) : null;
    const neighborSet = focus ? (neighbors.get(focus.id) || new Set()) : null;
    const connectedCount = layout.nodes.filter((node) => (neighbors.get(node.id)?.size || 0) > 0).length;
    const hubs = [...layout.nodes]
      .sort((a, b) => (neighbors.get(b.id)?.size || 0) - (neighbors.get(a.id)?.size || 0))
      .slice(0, 4);

    const sx = (n) => (80 + n * (MAP_VIEW_W - 160)).toFixed(1);
    const sy = (n) => (70 + n * (MAP_VIEW_H - 140)).toFixed(1);
    const types = [...new Set(layout.nodes.map((node) => node.type))]
      .filter((type) => type && type !== "page")
      .sort((a, b) => pageTypeLabel(a).localeCompare(pageTypeLabel(b)));

    return `
      <section class="lw-section lw-map">
        <div class="lw-map__head">
          <div>
            <h2>Map</h2>
            <p>${escapeHtml(
              focus
                ? `${focus.title} and nearby pages`
                : `${connectedCount} connected pages, ${layout.edges.length} link${layout.edges.length === 1 ? "" : "s"}`,
            )}</p>
          </div>
          <div class="lw-map__stats" aria-label="Map summary">
            ${mapStatHtml(layout.nodes.length, "pages")}
            ${mapStatHtml(layout.edges.length, layout.edges.length === 1 ? "link" : "links")}
            ${mapStatHtml(Math.max(0, layout.nodes.length - connectedCount), "unlinked")}
          </div>
        </div>
        <div class="lw-map-shell">
          <div class="lw-graph-shell">
            <div class="lw-graph-toolbar">
              <div class="lw-graph-toolbar__actions">
                <button class="btn btn--ghost btn--icon btn--sm" type="button" data-action="map-zoom-out" aria-label="Zoom out" title="Zoom out">${icon("minus")}</button>
                <span class="lw-map-zoom" data-map-zoom>100%</span>
                <button class="btn btn--ghost btn--icon btn--sm" type="button" data-action="map-zoom-in" aria-label="Zoom in" title="Zoom in">${icon("plus")}</button>
                <button class="btn btn--ghost btn--icon btn--sm" type="button" data-action="map-fit" aria-label="Fit map" title="Fit map">${icon("target")}</button>
                ${focus ? `<button class="btn btn--quiet btn--sm" type="button" data-action="map-clear">${icon("x")} Clear</button>` : ""}
              </div>
            </div>
            <svg class="lw-graph" viewBox="0 0 ${MAP_VIEW_W} ${MAP_VIEW_H}" role="img" aria-label="Page connection map">
              <defs>
                <filter id="lw-node-shadow" x="-50%" y="-50%" width="200%" height="200%">
                  <feDropShadow dx="0" dy="8" stdDeviation="10" flood-color="currentColor" flood-opacity="0.12" />
                </filter>
                <marker id="lw-edge-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
                  <path d="M0 0 8 4 0 8z" class="lw-graph__arrow" />
                </marker>
              </defs>
              <rect class="lw-graph__backdrop" x="0" y="0" width="${MAP_VIEW_W}" height="${MAP_VIEW_H}" rx="24" />
              <g data-map-viewport>
                <g class="lw-graph__edges">
                  ${layout.edges
                    .map((edge) => {
                      const a = byId.get(edge.from);
                      const b = byId.get(edge.to);
                      if (!a || !b) return "";
                      const active = focus && (edge.from === focus.id || edge.to === focus.id);
                      const dim = focus && !active;
                      const ax = Number(sx(a.x));
                      const ay = Number(sy(a.y));
                      const bx = Number(sx(b.x));
                      const by = Number(sy(b.y));
                      const mx = (ax + bx) / 2;
                      const my = (ay + by) / 2;
                      const dx = bx - ax;
                      const dy = by - ay;
                      const dist = Math.sqrt(dx * dx + dy * dy) || 1;
                      const curve = Math.min(48, dist * 0.16);
                      const cx = mx - (dy / dist) * curve;
                      const cy = my + (dx / dist) * curve;
                      return `<path class="lw-graph__edge${active ? " is-active" : ""}${dim ? " is-dim" : ""}" d="M ${ax.toFixed(1)} ${ay.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)}" marker-end="url(#lw-edge-arrow)" />`;
                    })
                    .join("")}
                </g>
                <g class="lw-graph__nodes">
                  ${layout.nodes
                    .map((node) => {
                      const dim = focus && node.id !== focus.id && !(neighborSet && neighborSet.has(node.id));
                      const selected = focus?.id === node.id;
                      const adjacent = focus && neighborSet?.has(node.id);
                      const deg = neighbors.get(node.id)?.size || 0;
                      const r = 17 + Math.min(15, Math.sqrt(deg + 1) * 5);
                      return `<g class="lw-graph__node${selected ? " is-selected" : ""}${adjacent ? " is-neighbor" : ""}${dim ? " is-dim" : ""}" data-action="map-focus" data-id="${escapeHtml(node.id)}" transform="translate(${sx(node.x)} ${sy(node.y)})" tabindex="0" role="button" aria-label="${escapeHtml(node.title)}">
                        <circle class="lw-graph__halo" r="${(r + 16).toFixed(1)}" />
                        <circle class="lw-graph__ring" r="${(r + 6).toFixed(1)}" />
                        <circle class="lw-graph__dot lw-graph__dot--${escapeHtml(node.type || "page")}" r="${r.toFixed(1)}" />
                        ${deg ? `<text class="lw-graph__degree" y="4">${deg}</text>` : ""}
                        <text class="lw-graph__label" y="${(r + 24).toFixed(1)}">${escapeHtml(snippet(node.title, 22))}</text>
                      </g>`;
                    })
                    .join("")}
                </g>
              </g>
            </svg>
            ${
              types.length
                ? `<div class="lw-graph__legend" aria-hidden="true">${types
                    .map((type) => `<span class="lw-graph__legend-item"><span class="lw-graph__legend-dot lw-graph__dot--${escapeHtml(type)}"></span>${escapeHtml(pageTypeLabel(type))}</span>`)
                    .join("")}</div>`
                : ""
            }
          </div>
          ${focus ? mapFocusDetailHtml(focus, neighborSet, byId, incoming, outgoing) : mapOverviewPanelHtml(hubs, neighbors)}
        </div>
      </section>
    `;
  }

  function mapStatHtml(value, label) {
    return `<span class="lw-map-stat"><strong>${value}</strong><span>${escapeHtml(label)}</span></span>`;
  }

  function mapOverviewPanelHtml(hubs, neighbors) {
    return `
      <aside class="lw-card lw-map-panel">
        <div class="lw-card__head">
          <div>
            <h3>Most connected</h3>
          </div>
        </div>
        <div class="lw-map-hubs">
          ${hubs
            .map((node) => {
              const count = neighbors.get(node.id)?.size || 0;
              return `<button class="lw-map-hub" type="button" data-action="map-focus" data-id="${escapeHtml(node.id)}">
                <span class="lw-row__icon lw-row__icon--${escapeHtml(node.type || "page")}" aria-hidden="true">${icon(pageTypeIcon(node.type))}</span>
                <span><strong>${escapeHtml(snippet(node.title, 34))}</strong><small>${count} link${count === 1 ? "" : "s"}</small></span>
              </button>`;
            })
            .join("")}
        </div>
      </aside>
    `;
  }

  function mapFocusDetailHtml(focus, neighborSet, byId, incoming, outgoing) {
    const page = wikiPages().find((item) => normalizePagePath(item.relativePath || item.path) === focus.id) || { relativePath: focus.id, title: focus.title, type: focus.type, sourceRefs: [], outgoingLinks: [] };
    const sources = Array.isArray(page.sourceRefs) ? page.sourceRefs : [];
    const neighbors = neighborSet ? [...neighborSet].map((id) => byId.get(id)).filter(Boolean) : [];
    return `
      <aside class="lw-card lw-map-panel lw-map__detail">
        <div class="lw-card__head">
          <div class="lw-map__detail-title">
            <span class="lw-row__icon lw-row__icon--${escapeHtml(focus.type || "page")}" aria-hidden="true">${icon(pageTypeIcon(focus.type))}</span>
            <div>
              <h3>${escapeHtml(focus.title)}</h3>
              <code class="lw-change__path">${escapeHtml(focus.id)}</code>
            </div>
          </div>
          <button class="btn btn--ghost btn--icon btn--sm" type="button" data-action="map-focus" data-id="${escapeHtml(focus.id)}" aria-label="Deselect">${icon("x")}</button>
        </div>
        <div class="lw-map-panel__metrics">
          ${mapStatHtml(incoming.get(focus.id) || 0, "in")}
          ${mapStatHtml(outgoing.get(focus.id) || 0, "out")}
          ${mapStatHtml(neighbors.length, "nearby")}
        </div>
        <dl class="lw-keyvals">
          <div><dt>Linked to</dt><dd>${neighbors.length ? neighbors.map((node) => `<button class="lw-link-chip" type="button" data-action="map-focus" data-id="${escapeHtml(node.id)}">${icon("route")}${escapeHtml(snippet(node.title, 26))}</button>`).join(" ") : "<span class='lw-quiet'>No connections</span>"}</dd></div>
          <div><dt>Sources</dt><dd>${
            sources.length
              ? sources.map((source) => `<code>${escapeHtml(baseName(source.path || source))}</code>`).join(" ")
              : "<span class='lw-quiet'>None linked</span>"
          }</dd></div>
        </dl>
        <div class="lw-row__detail-actions">
          <button class="btn btn--quiet btn--sm" type="button" data-action="copy-path" data-path="${escapeHtml(focus.id)}">${icon("copy")} Copy path</button>
          <button class="btn btn--quiet btn--icon btn--sm" type="button" data-action="reveal-wiki-file" data-path="${escapeHtml(focus.id)}" title="Show in folder" aria-label="Show ${escapeHtml(focus.title)} in folder">${icon("external")}</button>
          <button class="btn btn--quiet btn--sm" type="button" data-action="wiki">${icon("chevron-right")} Open pages</button>
        </div>
      </aside>
    `;
  }

  // -- Wiki view -----------------------------------------------------------

  function wikiViewHtml() {
    const pages = wikiPages();
    if (!pages.length) {
      return `
        <section class="lw-section">
          ${sectionHead("Wiki", "The pages Living Wiki keeps for you.")}
          ${emptyHtml("book", "No pages yet", "Run an update to turn your sources into wiki pages.", "Update now", "update-now")}
        </section>
      `;
    }
    const counts = pages.reduce((acc, page) => {
      const type = page.type || pageTypeFromPath(page.relativePath || page.path);
      acc[type] = (acc[type] || 0) + 1;
      return acc;
    }, {});
    const types = Object.keys(counts).sort((a, b) => pageTypeLabel(a).localeCompare(pageTypeLabel(b)));
    const filterOptions = [
      { type: "all", label: "All pages", count: pages.length },
      ...types.map((type) => ({ type, label: pageTypeLabel(type), count: counts[type] })),
    ];
    if (!filterOptions.some((option) => option.type === state.pageType)) state.pageType = "all";

    return `
      <section class="lw-section">
        ${sectionHead("Wiki", `${pages.length} page${pages.length === 1 ? "" : "s"} kept current from your sources.`)}
        <div class="lw-toolbar">
          <div class="lw-search">
            ${icon("search")}
            <input type="search" data-search-pages placeholder="Search pages" aria-label="Search pages" value="${escapeHtml(state.pageQuery)}" />
            ${state.pageQuery ? `<button class="lw-search__clear" type="button" data-action="clear-search" aria-label="Clear search">${icon("x")}</button>` : ""}
          </div>
          ${pageFilterMenuHtml(filterOptions)}
        </div>
        <div class="lw-list-scroll">
          <div class="lw-list" data-pages>
            ${pages.map(pageRowHtml).join("")}
          </div>
          <p class="lw-empty" data-pages-empty hidden>No pages match your search.</p>
        </div>
      </section>
    `;
  }

  function pageRowHtml(page) {
    const relativePath = normalizePagePath(page.relativePath || page.path);
    const title = pageDisplayTitle(page, relativePath);
    const type = page.type || pageTypeFromPath(relativePath);
    const sources = Array.isArray(page.sourceRefs) ? page.sourceRefs : [];
    const expanded = state.expandedPage === relativePath;
    const links =
      (Array.isArray(page.incomingLinks) ? page.incomingLinks.length : 0) +
      (Array.isArray(page.outgoingLinks) ? page.outgoingLinks.length : 0);
    return `
      <div class="lw-row${expanded ? " is-open" : ""}" data-type="${escapeHtml(type)}" data-search="${escapeHtml(`${title} ${relativePath} ${pageTypeLabel(type)}`)}">
        <button class="lw-row__head" type="button" data-action="toggle-page" data-id="${escapeHtml(relativePath)}" aria-expanded="${expanded}">
          <span class="lw-row__icon lw-row__icon--${escapeHtml(type)}" aria-hidden="true">${icon(pageTypeIcon(type))}</span>
          <span class="lw-row__text">
            <span class="lw-row__title">${escapeHtml(title)}</span>
            <span class="lw-row__sub">${escapeHtml(relativePath)}</span>
          </span>
          <span class="lw-row__meta">
            ${pill(pageTypeLabel(type))}
            <time>${escapeHtml(relativeTime(page.updatedAt || page.modifiedAt))}</time>
            <span class="lw-row__chevron" aria-hidden="true">${icon("chevron-down")}</span>
          </span>
        </button>
        ${
          expanded
            ? `<div class="lw-row__detail">
                 <dl class="lw-keyvals">
                   <div><dt>Sources</dt><dd>${
                     sources.length
                       ? sources.map((source) => `<code>${escapeHtml(baseName(source.path || source))}</code>`).join(" ")
                       : "<span class='lw-quiet'>None linked yet</span>"
                   }</dd></div>
                   <div><dt>Links</dt><dd>${links ? `${links} connection${links === 1 ? "" : "s"}` : "<span class='lw-quiet'>Not linked to other pages</span>"}</dd></div>
                 </dl>
                 <div class="lw-row__detail-actions">
                   <button class="btn btn--quiet btn--sm" type="button" data-action="copy-path" data-path="${escapeHtml(relativePath)}">${icon("copy")} Copy path</button>
                   <button class="btn btn--quiet btn--icon btn--sm" type="button" data-action="reveal-wiki-file" data-path="${escapeHtml(relativePath)}" title="Show in folder" aria-label="Show ${escapeHtml(title)} in folder">${icon("external")}</button>
                 </div>
               </div>`
            : ""
        }
      </div>
    `;
  }

  function applyPageFilter() {
    const list = appEl.querySelector("[data-pages]");
    if (!list) return;
    const query = state.pageQuery.trim().toLowerCase();
    const type = state.pageType;
    let visible = 0;
    list.querySelectorAll(".lw-row").forEach((row) => {
      const haystack = (row.getAttribute("data-search") || "").toLowerCase();
      const rowType = row.getAttribute("data-type") || "";
      const match = (type === "all" || rowType === type) && (!query || haystack.includes(query));
      row.classList.toggle("is-hidden", !match);
      if (match) visible += 1;
    });
    const emptyEl = appEl.querySelector("[data-pages-empty]");
    if (emptyEl) emptyEl.hidden = visible !== 0;
  }

  function focusSearch() {
    requestAnimationFrame(() => appEl.querySelector("[data-search-pages]")?.focus?.());
  }

  // -- Activity view -------------------------------------------------------

  function activityViewHtml() {
    const sources = Object.values(state.snapshot.sourceIndex?.sources || {});
    const issues = activityIssues();
    const runs = state.snapshot.runHistory || [];
    const visibleIssueLimit = 8;
    const visibleRunLimit = 8;
    const visibleIssues = state.showAllIssues ? issues : issues.slice(0, visibleIssueLimit);
    const visibleRuns = runs.slice(0, visibleRunLimit);
    const reviewCount = pendingReviews().length;
    const checking = state.checkingWikiIds.has(currentWikiId());
    const generatedMissingLinks = issues.filter((issue) => issue.kind === "missing_link" && issue.generated);
    const summaryTitle = issues.length
      ? `${issues.length} item${issues.length === 1 ? "" : "s"} to review`
      : checking
        ? "Checking your wiki"
        : "Everything looks current";
    const summaryBody = issues.length
      ? "Check these when you have a moment."
      : checking
        ? "You can switch wikis or keep working while this finishes."
      : "No issues found in pages, links, or sources.";
    return `
      <section class="lw-health-view">
        <div class="lw-health-summary">
          <span class="lw-health-summary__icon lw-health-summary__icon--${issues.length ? "warn" : "ok"}" aria-hidden="true">${icon(issues.length ? "alert" : "check-circle")}</span>
          <div class="lw-health-summary__text">
            <span class="lw-health-summary__eyebrow">Health</span>
            <h2>${escapeHtml(summaryTitle)}</h2>
            <p>${escapeHtml(summaryBody)}</p>
          </div>
          <div class="lw-health-summary__stats" aria-label="Health summary">
            ${healthMetricHtml(reviewCount, reviewCount === 1 ? "review" : "reviews")}
            ${healthMetricHtml(sources.length, sources.length === 1 ? "source" : "sources")}
            ${healthMetricHtml(runs.length, runs.length === 1 ? "update" : "updates")}
          </div>
        </div>
        <div class="lw-health-grid">
          <section class="lw-card lw-health-card">
            <div class="lw-card__head">
              <div>
                <h3>Needs attention</h3>
                <p class="lw-card__sub">${escapeHtml(checkSummary())}</p>
              </div>
              <div class="lw-card__actions">
                ${generatedMissingLinks.length ? `<button class="btn btn--sm" type="button" data-action="repair-generated-links" ${disabled()}>${icon("sync")} Clean up automatic links</button>` : ""}
                <button class="btn btn--primary btn--sm" type="button" data-action="run-checks" ${disabled(checking)}>${checking ? `<span class="lw-spin"></span> Checking` : `${icon("shield")} Run checks`}</button>
              </div>
            </div>
            <div class="lw-issues">
              ${issues.length ? visibleIssues.map(issueRowHtml).join("") : emptyInline("All clear. Run a check whenever you want a fresh pass.")}
            </div>
            ${issues.length > visibleIssueLimit ? `
              <p class="lw-card__foot">
                ${state.showAllIssues ? `Showing all ${issues.length} issues.` : `Showing ${visibleIssues.length} of ${issues.length} issues.`}
                <button class="lw-card__link" type="button" data-action="toggle-health-issues">${state.showAllIssues ? "Show fewer" : "Show all"}</button>
              </p>
            ` : ""}
          </section>
          <section class="lw-card lw-health-card">
            <div class="lw-card__head">
              <div>
                <h3>Recent updates</h3>
                <p class="lw-card__sub">${runs.length ? `${visibleRuns.length} shown` : "No updates yet."}</p>
              </div>
            </div>
            <div class="lw-timeline">
              ${runs.length ? visibleRuns.map(runRowHtml).join("") : emptyInline("No updates yet.")}
            </div>
          </section>
        </div>
        <section class="lw-card lw-health-sources">
          <div class="lw-card__head">
            <div>
              <h3>Sources</h3>
              <p class="lw-card__sub">${
                sources.length ? `${sources.length} file${sources.length === 1 ? "" : "s"} tracked.` : "No source files read yet."
              }</p>
            </div>
            <button class="btn btn--sm" type="button" data-action="update-all" title="Check all source files again." ${disabled()}>${icon("sync")} Re-read all</button>
          </div>
          <div class="lw-list lw-list--sources">
            ${sources.length ? sources.map(sourceRowHtml).join("") : sourcesEmptyHtml()}
          </div>
        </section>
      </section>
    `;
  }

  function healthMetricHtml(value, label) {
    return `<span class="lw-health-metric"><strong>${escapeHtml(String(value))}</strong><span>${escapeHtml(label)}</span></span>`;
  }

  function sourceRowHtml(source) {
    const status = source.status || "ready";
    const linkedPages = Array.isArray(source.linkedPages) ? source.linkedPages : [];
    const warnings = Array.isArray(source.warnings) ? source.warnings.filter(Boolean) : [];
    return `
      <div class="lw-row lw-row--static">
        <span class="lw-row__icon lw-row__icon--src" aria-hidden="true">${icon(sourceTypeIcon(source.kind))}</span>
        <span class="lw-row__text">
          <span class="lw-row__title">${escapeHtml(source.title || baseName(source.path || source.relativePath) || "Source")}</span>
          <span class="lw-row__sub">${escapeHtml(source.path || source.relativePath || "")}</span>
          <span class="lw-meta-line">
            <span>${escapeHtml(sourceTypeLabel(source.kind))}</span>
            <span>Changed ${escapeHtml(relativeTime(source.modifiedAt))}</span>
            <span>${escapeHtml(linkedPagesLabel(linkedPages))}</span>
          </span>
          ${warnings.length ? `<span class="lw-warn-line">${icon("alert")} ${escapeHtml(sourceWarningText(warnings))}</span>` : ""}
        </span>
        <span class="lw-row__meta">${statusPill(status)}</span>
      </div>
    `;
  }

  // -- First run -----------------------------------------------------------

  function firstRunHtml() {
    return `
      <div class="lw lw--intro">
        <header class="lw-app-head">
          <div class="lw-app-head__id">
            <span class="lw-logo" aria-hidden="true">${icon("book")}</span>
            <div>
              <h1>Living Wiki</h1>
              <p>No wiki folder yet</p>
            </div>
          </div>
          <button class="btn btn--secondary btn--sm" type="button" data-action="choose-folder" ${disabled()}>${state.busy ? `<span class="lw-spin"></span> Working` : `${icon("folder")} Choose folder`}</button>
        </header>
        <main class="lw-first-main">
          <section class="lw-empty-panel lw-empty-panel--first">
            <span class="lw-empty-panel__icon" aria-hidden="true">${icon("folder")}</span>
            <div>
              <h2>Choose a wiki folder</h2>
              <p>Pick a place for your wiki. Living Wiki will create a sources folder for notes, text files, and PDFs.</p>
            </div>
            <div class="lw-empty-panel__actions">
              <button class="btn btn--primary" type="button" data-action="choose-folder" ${disabled()}>${state.busy ? `<span class="lw-spin"></span> Working` : `${icon("folder")} Choose folder`}</button>
            </div>
            <p class="lw-empty-panel__note">${icon("shield")} Changes wait for your review.</p>
          </section>
        </main>
      </div>
    `;
  }

  function loadingHtml() {
    return `
      <div class="lw-shell lw-shell--loading lw-skeleton-shell" aria-busy="true" aria-label="Opening Living Wiki">
        <main class="lw-pane lw-pane--loading">
          <div class="lw-progress" aria-hidden="true"><span></span></div>
          <header class="lw-pane__head">
            <div class="lw-pane__id">
              <span class="lw-logo" aria-hidden="true">${icon("book")}</span>
              <div class="lw-pane__titles">
                <div class="lw-pane__title-row">
                  <h1>Living Wiki</h1>
                  <span class="lw-skel lw-skel--pill"></span>
                </div>
                <div class="lw-pane__meta">
                  <span>Opening workspace.</span>
                  <span class="lw-dot-sep" aria-hidden="true"></span>
                  <span class="lw-skel lw-skel--meta"></span>
                </div>
              </div>
            </div>
            <div class="lw-pane__actions" aria-hidden="true">
              <span class="lw-skel lw-skel--action"></span>
              <span class="lw-skel lw-skel--square"></span>
              <span class="lw-skel lw-skel--square"></span>
            </div>
          </header>
          <div class="lw-pane__body">
            <nav class="lw-lensbar" aria-hidden="true">
              <span class="lw-skel lw-skel--tab"></span>
              <span class="lw-skel lw-skel--tab"></span>
              <span class="lw-skel lw-skel--tab"></span>
              <span class="lw-skel lw-skel--tab"></span>
            </nav>
            <div class="lw-pane__lens">
              <section class="lw-skel-section">
                <div class="lw-skel-section__head">
                  <span class="lw-skel lw-skel--heading"></span>
                  <span class="lw-skel lw-skel--subheading"></span>
                </div>
                <div class="lw-list">
                  <div class="lw-row lw-row--static"><span class="lw-skel lw-skel--row-icon"></span><span class="lw-skel lw-skel--row-main"><span></span><span></span></span><span class="lw-skel lw-skel--badge"></span></div>
                  <div class="lw-row lw-row--static"><span class="lw-skel lw-skel--row-icon"></span><span class="lw-skel lw-skel--row-main"><span></span><span></span></span><span class="lw-skel lw-skel--badge"></span></div>
                  <div class="lw-row lw-row--static"><span class="lw-skel lw-skel--row-icon"></span><span class="lw-skel lw-skel--row-main"><span></span><span></span></span><span class="lw-skel lw-skel--badge"></span></div>
                </div>
              </section>
            </div>
          </div>
        </main>
      </div>
    `;
  }

  // -- Small render helpers (closures) ------------------------------------

  function disabled(condition = false) {
    return state.busy || condition ? "disabled" : "";
  }

  function reviewActionsMenuHtml(count) {
    const open = state.reviewMenuOpen;
    return `
      <div class="lw-menu" data-review-actions>
        <button class="btn btn--ghost btn--icon btn--sm lw-menu__trigger" type="button" data-action="toggle-review-actions" aria-haspopup="menu" aria-expanded="${open}" aria-label="Review actions" ${disabled()}>
          ${icon("more-vertical")}
        </button>
        ${
          open
            ? `<div class="lw-menu__content" role="menu" aria-label="Review actions">
                 <button class="lw-menu__item" type="button" role="menuitem" data-action="update-now" ${disabled()}>${icon("sync")}<span>Update again</span></button>
                 <button class="lw-menu__item" type="button" role="menuitem" data-action="accept-all-reviews" ${disabled(!count)}>${icon("check")}<span>Accept all</span></button>
                 <span class="lw-menu__separator" aria-hidden="true"></span>
                 <button class="lw-menu__item lw-menu__item--danger" type="button" role="menuitem" data-action="reject-all-reviews" ${disabled(!count)}>${icon("x")}<span>Reject all...</span></button>
               </div>`
            : ""
        }
      </div>
    `;
  }

  function pageFilterMenuHtml(options) {
    const active = options.find((option) => option.type === state.pageType) || options[0];
    const open = state.pageFilterOpen;
    return `
      <div class="lw-filter" data-page-filter>
        <button class="lw-filter__trigger" type="button" data-action="toggle-page-filter" aria-haspopup="menu" aria-expanded="${open}" aria-label="Filter pages">
          ${icon("filter")}
          <span class="lw-filter__label">${escapeHtml(active.label)}</span>
          <span class="lw-filter__count">${escapeHtml(String(active.count))}</span>
          ${icon("chevron-down")}
        </button>
        ${
          open
            ? `<div class="lw-filter__menu" role="menu" aria-label="Filter pages">
                 <div class="lw-filter__menu-head">Filter pages</div>
                 ${options.map(pageFilterItemHtml).join("")}
               </div>`
            : ""
        }
      </div>
    `;
  }

  function pageFilterItemHtml(option) {
    const active = state.pageType === option.type;
    return `
      <button class="lw-filter__item${active ? " is-active" : ""}" type="button" role="menuitemradio" aria-checked="${active}" data-action="filter-type" data-path="${escapeHtml(option.type)}">
        <span class="lw-filter__check" aria-hidden="true">${icon("check")}</span>
        <span class="lw-filter__item-label">${escapeHtml(option.label)}</span>
        <span class="lw-filter__item-count">${escapeHtml(String(option.count))}</span>
      </button>
    `;
  }

  function focusActivePageFilter() {
    requestAnimationFrame(() => appEl.querySelector(".lw-filter__item.is-active")?.focus?.());
  }

  function focusPageFilterButton() {
    requestAnimationFrame(() => appEl.querySelector(".lw-filter__trigger")?.focus?.());
  }

  function focusReviewMenuFirstItem() {
    requestAnimationFrame(() => appEl.querySelector(".lw-menu__item:not(:disabled)")?.focus?.());
  }

  function focusReviewMenuButton() {
    requestAnimationFrame(() => appEl.querySelector(".lw-menu__trigger")?.focus?.());
  }

  function issueRowHtml(issue) {
    const tone = issue.tone || "info";
    const missingLinkActions = issue.kind === "missing_link"
      ? `<span class="lw-issue__actions">
           <button class="btn btn--quiet btn--sm" type="button" data-action="create-missing-page" data-id="${escapeHtml(issue.id)}" ${disabled()}>Create page</button>
           <button class="btn btn--quiet btn--sm" type="button" data-action="remove-missing-link" data-id="${escapeHtml(issue.id)}" ${disabled()}>Remove link</button>
         </span>`
      : "";
    return `
      <div class="lw-issue">
        <span class="lw-issue__icon lw-tone--${escapeHtml(tone)}" aria-hidden="true">${icon(toneIconName(tone))}</span>
        <span class="lw-issue__text">
          <span class="lw-issue__title">${escapeHtml(issue.title)}</span>
          <span class="lw-issue__detail">${escapeHtml(issue.detail)}</span>
          ${missingLinkActions}
        </span>
        ${issue.path ? `<code class="lw-issue__path">${escapeHtml(baseName(issue.path))}</code>` : ""}
      </div>
    `;
  }

  function runRowHtml(run) {
    const status = run.status || "completed";
    return `
      <div class="lw-run">
        <span class="lw-run__dot lw-tone--${escapeHtml(runTone(status))}" aria-hidden="true"></span>
        <span class="lw-run__text">
          <span class="lw-run__title">${escapeHtml(run.summary || "Wiki update")}</span>
          <span class="lw-run__sub">${escapeHtml(runStatusLabel(status))} · ${escapeHtml(relativeTime(run.completedAt || run.startedAt))}</span>
        </span>
      </div>
    `;
  }

  function reviewIntro(count) {
    return count === 1
      ? "One proposed change is waiting. Open it to see what would change."
      : `${count} proposed changes are waiting. Open each to accept, edit, or reject.`;
  }

  // -- Toast ---------------------------------------------------------------

  let toastTimer;
  let activeToast = null;
  function notify(message, tone = "info") {
    if (!message) return;
    // Drop any in-flight toast without waiting on a transition that may never
    // fire (e.g. when a newer toast replaced it before it started animating).
    if (activeToast) {
      activeToast.ontransitionend = null;
      activeToast.remove();
      activeToast = null;
    }
    toastEl.innerHTML = `<div class="lw-toast lw-tone--${tone}" role="status"><span class="lw-toast__icon">${icon(toneIconName(tone))}</span><span>${escapeHtml(message)}</span></div>`;
    const node = toastEl.firstElementChild;
    activeToast = node;
    requestAnimationFrame(() => node && node.setAttribute("data-show", ""));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (!node) return;
      const clear = () => {
        node.ontransitionend = null;
        node.remove();
        if (activeToast === node) activeToast = null;
      };
      node.ontransitionend = clear;
      node.removeAttribute("data-show");
      // Fallback in case the transition is skipped or interrupted.
      setTimeout(clear, 360);
    }, 3600);
  }

  function sectionHead(title, sub) {
    return `<div class="lw-section__head"><div><h2>${escapeHtml(title)}</h2>${sub ? `<p class="lw-section__sub">${escapeHtml(sub)}</p>` : ""}</div></div>`;
  }

  function emptyHtml(iconName, title, body, actionLabel, action) {
    return `
      <div class="lw-empty-state">
        <span class="lw-empty-state__icon" aria-hidden="true">${icon(iconName)}</span>
        <h3>${escapeHtml(title)}</h3>
        <p>${escapeHtml(body)}</p>
        ${actionLabel ? `<button class="btn btn--primary" type="button" data-action="${action}" ${disabled()}>${escapeHtml(actionLabel)}</button>` : ""}
      </div>
    `;
  }

  function emptyInline(message) {
    return `<p class="lw-empty">${escapeHtml(message)}</p>`;
  }

  function sourcesEmptyHtml() {
    return emptyHtml(
      "folder",
      "No files in sources yet",
      "Add notes, text files, or PDFs to the sources folder, then run an update.",
      "Open sources folder",
      "open-sources-folder",
    );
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

  if (initialSnapshot?.project?.rootPath) {
    state.lens = pickLandingLens(state.snapshot);
  }
  render();
  void hydrateSidebarWidth();
  void hydrateSnapshot();

  async function hydrateSidebarWidth() {
    const storedWidth = await readSidebarWidth(msty);
    if (!state.sidebarWidthTouched) setSidebarWidth(storedWidth);
  }
}
