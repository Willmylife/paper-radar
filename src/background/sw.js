import { STORAGE_KEYS, ALARM_NAME, MSG, DEFAULT_SETTINGS } from '../shared/constants.js';
import {
  getSettings,
  loadAllData,
  upsertPapers,
  saveSyncMeta,
  computeUnreadBadgeCount
} from '../shared/storage.js';
import { fetchAllEnabledSources, searchPapersOnline, searchJournalsOnline } from './sources.js';

let activeSyncPromise = null;

export async function configureSidePanel() {
  try {
    if (globalThis.chrome?.sidePanel?.setPanelBehavior) {
      await globalThis.chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
    }
  } catch {
    // Ignore on browsers/environments where setPanelBehavior is unsupported
  }
}

export async function ensureAlarm(settingsOverride = null) {
  const alarmsApi = globalThis.chrome?.alarms;
  if (!alarmsApi) return;

  const settings = settingsOverride || (await getSettings());
  const refreshHours = Number(settings?.refreshHours ?? DEFAULT_SETTINGS.refreshHours);

  if (!Number.isFinite(refreshHours) || refreshHours <= 0) {
    await alarmsApi.clear(ALARM_NAME);
    return;
  }

  const periodInMinutes = Math.max(15, Math.round(refreshHours * 60));
  await alarmsApi.create(ALARM_NAME, { periodInMinutes });
}

export async function updateBadge() {
  const actionApi = globalThis.chrome?.action;
  if (!actionApi) return 0;

  const { papersById, userStateById, settings } = await loadAllData();
  const count = computeUnreadBadgeCount(papersById, userStateById, settings);
  const text = count > 0 ? (count > 99 ? '99+' : String(count)) : '';

  await actionApi.setBadgeBackgroundColor({ color: '#2563eb' });
  await actionApi.setBadgeText({ text });
  return count;
}

export async function runSync(deps = {}) {
  if (activeSyncPromise) {
    return activeSyncPromise;
  }

  activeSyncPromise = (async () => {
    const startedAt = new Date().toISOString();
    const checkpointStatus = {};

    await saveSyncMeta({
      status: 'syncing',
      startedAt,
      lastError: '',
      sourceStatus: checkpointStatus
    });

    try {
      const settings = await getSettings();
      const result = await fetchAllEnabledSources(settings, {
        ...deps,
        onSourceDone: (info) => {
          checkpointStatus[info.sourceId] = info;
          saveSyncMeta({
            status: 'syncing',
            startedAt,
            sourceStatus: { ...checkpointStatus }
          }).catch(() => {});
        }
      });

      const upsertResult = await upsertPapers(result.papers, settings);
      await updateBadge();

      const finishedAt = new Date().toISOString();
      const errorMessages = result.errors.map((e) => `${e.sourceId}: ${e.error}`);
      const allFailed =
        Object.keys(result.sourceStatus).length > 0 &&
        Object.values(result.sourceStatus).every((s) => !s.ok);

      const finalMeta = {
        status: allFailed ? 'error' : 'idle',
        startedAt,
        lastSyncAt: finishedAt,
        lastAddedCount: upsertResult?.added ?? 0,
        lastUpdatedCount: upsertResult?.updated ?? 0,
        lastFetchedCount: result.papers.length,
        sourceStatus: result.sourceStatus,
        lastError: errorMessages.join('; ')
      };
      await saveSyncMeta(finalMeta);

      return {
        ok: true,
        ...finalMeta
      };
    } catch (err) {
      const finishedAt = new Date().toISOString();
      const message = err?.message || String(err);
      await saveSyncMeta({
        status: 'error',
        startedAt,
        lastSyncAt: finishedAt,
        sourceStatus: checkpointStatus,
        lastError: message
      });
      return {
        ok: false,
        error: message
      };
    } finally {
      activeSyncPromise = null;
    }
  })();

  return activeSyncPromise;
}

export async function handleStartupOrInstall() {
  await configureSidePanel();
  const settings = await getSettings();
  await ensureAlarm(settings);
  await updateBadge();
}

export async function handleAlarm(alarm) {
  if (alarm?.name === ALARM_NAME) {
    return runSync();
  }
  return null;
}

export function handleMessage(message, _sender, sendResponse) {
  const type = message?.type;
  const searchOnlineMsg = MSG.SEARCH_ONLINE || 'SEARCH_ONLINE';
  const searchJournalsMsg = MSG.SEARCH_JOURNALS || 'SEARCH_JOURNALS';
  if (
    type !== MSG.SYNC_NOW &&
    type !== MSG.UPDATE_BADGE &&
    type !== MSG.UPDATE_ALARM &&
    type !== MSG.GET_SYNC_STATUS &&
    type !== searchOnlineMsg &&
    type !== searchJournalsMsg
  ) {
    return false;
  }

  (async () => {
    try {
      if (type === MSG.SYNC_NOW) {
        const res = await runSync();
        sendResponse(res);
        return;
      }

      if (type === MSG.UPDATE_BADGE) {
        const count = await updateBadge();
        sendResponse({ ok: true, count });
        return;
      }

      if (type === MSG.UPDATE_ALARM) {
        const settings = await getSettings();
        if (message.refreshHours !== undefined) {
          settings.refreshHours = Number(message.refreshHours);
        }
        await ensureAlarm(settings);
        sendResponse({ ok: true });
        return;
      }

      if (type === MSG.GET_SYNC_STATUS) {
        const { syncMeta } = await loadAllData();
        sendResponse({
          ok: true,
          syncMeta: syncMeta || { status: 'idle', sourceStatus: {} },
          isSyncing: Boolean(activeSyncPromise),
          storageKey: STORAGE_KEYS.SYNC_META
        });
        return;
      }

      if (type === searchOnlineMsg) {
        const settings = await getSettings();
        const result = await searchPapersOnline(message.query, settings);
        const upsertResult = await upsertPapers(result.papers, settings);
        await updateBadge();
        sendResponse({
          ok: true,
          count: result.papers.length,
          added: upsertResult?.added ?? 0,
          updated: upsertResult?.updated ?? 0,
          paperIds: result.papers.map((p) => p.id),
          errors: result.errors
        });
        return;
      }

      if (type === searchJournalsMsg) {
        const query = String(message.query || '').trim();
        if (!query) {
          sendResponse({ ok: false, error: 'Query is required', results: [], errors: [] });
          return;
        }
        const settings = await getSettings();
        const { results, errors } = await searchJournalsOnline(query, settings);
        sendResponse({ ok: true, results, errors });
      }
    } catch (err) {
      sendResponse({ ok: false, error: err?.message || String(err) });
    }
  })();

  return true;
}

export function registerServiceWorkerListeners(chromeObj = globalThis.chrome) {
  if (!chromeObj) return;

  chromeObj.runtime?.onInstalled?.addListener(() => {
    handleStartupOrInstall().catch(() => {});
  });

  chromeObj.runtime?.onStartup?.addListener(() => {
    handleStartupOrInstall().catch(() => {});
  });

  chromeObj.alarms?.onAlarm?.addListener((alarm) => {
    handleAlarm(alarm).catch(() => {});
  });

  chromeObj.runtime?.onMessage?.addListener(handleMessage);
}

registerServiceWorkerListeners();
