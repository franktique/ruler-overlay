'use strict';

const SETTINGS_KEY = 'ruler_settings';
const DEFAULT      = { enabled: false, unit: 'px', defaultColor: '#e74c3c' };

document.addEventListener('DOMContentLoaded', async () => {
  const [tab]   = await chrome.tabs.query({ active: true, currentWindow: true });
  const tabId   = tab?.id;

  // Load settings from storage
  const stored   = await chrome.storage.local.get(SETTINGS_KEY);
  const settings = { ...DEFAULT, ...(stored[SETTINGS_KEY] || {}) };

  // Apply to UI
  document.getElementById('toggle-enabled').checked = settings.enabled;
  setActiveUnit(settings.unit);
  document.getElementById('default-color').value    = settings.defaultColor;
  document.querySelector('.color-hex').textContent  = settings.defaultColor;

  // Try to get current state from content script
  const state = await sendMsg(tabId, { action: 'getState' });
  if (state) {
    updateGuideCount(state.guideCount);
  } else {
    document.getElementById('unavailable-msg').classList.remove('hidden');
    document.querySelector('.controls').classList.add('disabled');
  }

  // Toggle enabled
  document.getElementById('toggle-enabled').addEventListener('change', async (e) => {
    const value = e.target.checked;
    await saveSettings({ enabled: value });
    sendMsg(tabId, { action: 'setEnabled', value });
  });

  // Unit selector
  document.getElementById('unit-selector').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-unit]');
    if (!btn) return;
    const unit = btn.dataset.unit;
    setActiveUnit(unit);
    await saveSettings({ unit });
    sendMsg(tabId, { action: 'setUnit', value: unit });
  });

  // Color picker (debounced)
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

  // Clear all guides
  document.getElementById('btn-clear-all').addEventListener('click', async () => {
    const result = await sendMsg(tabId, { action: 'clearGuides' });
    if (result) updateGuideCount(0);
  });
});

function setActiveUnit(unit) {
  document.querySelectorAll('#unit-selector button').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.unit === unit);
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
