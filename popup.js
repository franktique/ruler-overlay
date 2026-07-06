'use strict';

const SETTINGS_KEY = 'ruler_settings';
const DEFAULT      = { enabled: false, unit: 'px', defaultColor: '#e74c3c', lineWidth: 1 };

document.addEventListener('DOMContentLoaded', async () => {
  const [[tab], stored] = await Promise.all([
    chrome.tabs.query({ active: true, currentWindow: true }),
    chrome.storage.local.get(SETTINGS_KEY),
  ]);
  const tabId   = tab?.id;
  const settings = { ...DEFAULT, ...(stored[SETTINGS_KEY] || {}) };

  // Apply to UI immediately
  document.getElementById('toggle-enabled').checked = settings.enabled;
  setActiveUnit(settings.unit);
  setActiveLineWidth(settings.lineWidth);
  document.getElementById('default-color').value    = settings.defaultColor;
  document.querySelector('.color-hex').textContent  = settings.defaultColor;

  // Attach all event listeners immediately so the UI is responsive right away
  document.getElementById('toggle-enabled').addEventListener('change', async (e) => {
    const value = e.target.checked;
    await saveSettings({ enabled: value });
    sendMsg(tabId, { action: 'setEnabled', value });
  });

  document.getElementById('unit-selector').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-unit]');
    if (!btn) return;
    const unit = btn.dataset.unit;
    setActiveUnit(unit);
    await saveSettings({ unit });
    sendMsg(tabId, { action: 'setUnit', value: unit });
  });

  document.getElementById('line-width-selector').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-width]');
    if (!btn) return;
    const lineWidth = Number(btn.dataset.width);
    setActiveLineWidth(lineWidth);
    await saveSettings({ lineWidth });
    sendMsg(tabId, { action: 'setLineWidth', value: lineWidth });
  });

  let colorTimer = null;
  document.getElementById('default-color').addEventListener('input', (e) => {
    const color = e.target.value;
    document.querySelector('.color-hex').textContent = color;
    clearTimeout(colorTimer);
    colorTimer = setTimeout(async () => {
      await saveSettings({ defaultColor: color });
      sendMsg(tabId, { action: 'setDefaultColor', value: color });
    }, 200);
  });

  document.getElementById('btn-clear-all').addEventListener('click', async () => {
    const result = await sendMsg(tabId, { action: 'clearGuides' });
    if (result) updateGuideCount(0);
  });

  // Fetch guide count from content script, injecting it on-demand if needed
  getStateEnsuringScript(tabId).then((state) => {
    if (state) {
      updateGuideCount(state.guideCount);
    } else {
      document.getElementById('unavailable-msg').classList.remove('hidden');
      document.querySelector('.controls').classList.add('disabled');
    }
  });
});

async function getStateEnsuringScript(tabId) {
  // Direct attempt (normal case: content script already present)
  let state = await sendMsg(tabId, { action: 'getState' });
  if (state) return state;

  // Failed: the tab may have been opened before the extension loaded, leaving
  // no (or an invalidated) content script. Inject it on-demand — the
  // __rulerOverlayActive guard in content.js makes re-injection a safe no-op.
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
  } catch {
    return null; // genuinely restricted page (chrome://, Web Store, PDF, etc.)
  }

  // Retry while the freshly injected script initializes
  for (let i = 0; i < 10; i++) {
    state = await sendMsg(tabId, { action: 'getState' });
    if (state) return state;
    await new Promise((r) => setTimeout(r, 100));
  }
  return null;
}

function setActiveUnit(unit) {
  document.querySelectorAll('#unit-selector button').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.unit === unit);
  });
}

function setActiveLineWidth(lineWidth) {
  document.querySelectorAll('#line-width-selector button').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.width) === lineWidth);
  });
}

function updateGuideCount(count) {
  const span  = document.getElementById('guide-count');
  span.textContent = count === 1 ? '1 guide on this page' : `${count} guides on this page`;
}

async function saveSettings(partial) {
  const stored   = await chrome.storage.local.get(SETTINGS_KEY);
  const current  = { ...DEFAULT, ...(stored[SETTINGS_KEY] || {}) };
  await chrome.storage.local.set({ [SETTINGS_KEY]: { ...current, ...partial } });
}

async function sendMsg(tabId, msg) {
  try {
    return await chrome.tabs.sendMessage(tabId, msg);
  } catch {
    return null;
  }
}
