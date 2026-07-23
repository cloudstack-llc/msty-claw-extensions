// @ts-check
/// <reference path="../msty-extension-api.d.ts" />

// Msty Claw loads this module directly from the extension ZIP.
// Living Wiki keeps the runtime thin: commands open the full workspace or run
// the same update flow that the full view uses.

import {
  COMMANDS,
  VIEW_ID,
  createReviewFromMessage,
  getViewSnapshot,
  listChatScopes,
  provideChatContext,
  runIngest,
  toolListRelated,
  toolListWikis,
  toolProposeUpdate,
  toolReadIndex,
  toolReadPage,
  toolReadSourceSummary,
  toolSearch,
} from "./core.js";

const WORKSPACE_VIEW_ID = "living_wiki";
const OPEN_VIEW_SURFACES = [
  { id: VIEW_ID, kind: "fullView" },
  { id: WORKSPACE_VIEW_ID, kind: "fullView" },
];

/** @param {Msty.ExtensionApi} msty */
export async function activate(msty) {
  const disposables = [];

  if (typeof msty.ui?.registerWorkspaceItem === "function") {
    disposables.push(
      msty.ui.registerWorkspaceItem({
        id: "living_wiki",
        title: "Living Wiki",
        label: "Living Wiki",
        tooltip: "Open Living Wiki",
        icon: "static/icon.svg",
        entry: "view.js",
        priority: 35,
      }),
    );
  }

  if (typeof msty.ui?.registerFullView === "function") {
    disposables.push(
      msty.ui.registerFullView({
        id: VIEW_ID,
        title: "Living Wiki",
        label: "Living Wiki",
        icon: "static/icon.svg",
        entry: "view.js",
        size: "wide",
      }),
    );
  }

  if (typeof msty.commands?.register === "function") {
    disposables.push(
      msty.commands.register({
        id: "living_wiki_open",
        name: "living-wiki",
        label: "Open Living Wiki",
        description: "Open the Living Wiki workspace.",
        command: COMMANDS.open,
      }),
    );
    disposables.push(
      msty.commands.register({
        id: "living_wiki_update_now",
        name: "living-wiki-update",
        label: "Update Living Wiki",
        description: "Read changed source files and prepare wiki updates.",
        command: COMMANDS.updateNow,
      }),
    );
  }

  return {
    async run(command, payload = {}, hostContext = {}) {
      if (command === COMMANDS.open) {
        return openLivingWiki(msty, payload);
      }

      if (command === COMMANDS.updateNow) {
        const result = await runIngest(msty, { ...payload, mode: payload?.mode || "changed", source: "manual" });
        await openLivingWiki(msty);
        return result;
      }

      if (command === COMMANDS.ingestChangedFiles) {
        const result = await runIngest(msty, {
          ...(payload || {}),
          mode: payload?.arguments?.mode || payload?.mode || "changed",
          source: payload?.source || "automation",
        });
        await syncOpenLivingWikiView(msty);
        return result;
      }

      if (command === COMMANDS.provideChatContext) {
        return provideChatContext(msty, payload);
      }

      if (command === COMMANDS.listChatScopes) {
        return listChatScopes(msty, payload);
      }

      if (command === COMMANDS.toolListWikis) {
        return toolListWikis(msty, payload, hostContext);
      }

      if (command === COMMANDS.toolReadIndex) {
        return toolReadIndex(msty, payload, hostContext);
      }

      if (command === COMMANDS.toolSearch) {
        return toolSearch(msty, payload, hostContext);
      }

      if (command === COMMANDS.toolReadPage) {
        return toolReadPage(msty, payload, hostContext);
      }

      if (command === COMMANDS.toolReadSourceSummary) {
        return toolReadSourceSummary(msty, payload, hostContext);
      }

      if (command === COMMANDS.toolListRelated) {
        return toolListRelated(msty, payload, hostContext);
      }

      if (command === COMMANDS.toolProposeUpdate) {
        return toolProposeUpdate(msty, payload, hostContext);
      }

      if (command === COMMANDS.createReviewFromMessage) {
        try {
          return await createReviewFromMessage(msty, payload);
        } catch (error) {
          return { message: error instanceof Error ? error.message : String(error) };
        }
      }

      return undefined;
    },
    dispose() {
      disposeAll(disposables);
    },
  };
}

async function syncOpenLivingWikiView(msty) {
  if (typeof msty.ui?.updateSurface !== "function") return;
  let snapshot;
  try {
    snapshot = await getViewSnapshot(msty);
  } catch {
    // Task runs should never fail just because the visible surface cannot sync.
    return;
  }
  for (const surface of OPEN_VIEW_SURFACES) {
    try {
      await msty.ui.updateSurface({
        ...surface,
        context: snapshot,
      });
    } catch {
      // A surface may not be open, or the host may not support updating it.
      // Keep syncing the remaining Living Wiki surfaces.
    }
  }
}

function openLivingWiki(msty, payload = {}) {
  // Workspace and full-view activations already mount the declared view
  // optimistically. Returning here avoids replacing that view while its own
  // asynchronous hydration is in progress.
  if (
    payload?.source === "surface" &&
    (payload?.surface === "workspace" || payload?.surface === "fullView")
  ) {
    return { opened: true };
  }

  const context = { loading: true };
  const request = {
    id: VIEW_ID,
    kind: "fullView",
    context,
  };

  if (typeof msty.ui?.openContribution === "function") {
    void Promise.resolve(msty.ui.openContribution(request)).catch(() => undefined);
    return { opened: true };
  }

  const opened = msty.ui?.openFullView?.({
    id: VIEW_ID,
    title: "Living Wiki",
    entry: "view.js",
    width: "wide",
    context,
  });
  void Promise.resolve(opened).catch(() => undefined);
  return { opened: true };
}

function disposeAll(disposables) {
  while (disposables.length) {
    try {
      disposables.pop()?.();
    } catch {
      /* Best-effort cleanup only. */
    }
  }
}
