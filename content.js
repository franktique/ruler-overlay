'use strict';

// ─── Section 1: Constants ─────────────────────────────────────────────────────

const RULER_THICKNESS = 20;
const STORAGE_SETTINGS_KEY = 'ruler_settings';
const STORAGE_GUIDES_KEY = 'ruler_guides';
const DEFAULT_SETTINGS = { enabled: false, unit: 'px', defaultColor: '#e74c3c', lineWidth: 1 };

function getUrlKey() {
  return window.location.origin + window.location.pathname;
}

const SHADOW_CSS = `
* { box-sizing: border-box; margin: 0; padding: 0; }

#corner {
  position: fixed;
  top: 0; left: 0;
  width: ${RULER_THICKNESS}px; height: ${RULER_THICKNESS}px;
  background: #e8e8e8;
  border-right: 1px solid #bbb;
  border-bottom: 1px solid #bbb;
  z-index: 4;
  pointer-events: auto;
}

#h-ruler {
  position: fixed;
  top: 0; left: ${RULER_THICKNESS}px;
  height: ${RULER_THICKNESS}px;
  z-index: 3;
  pointer-events: auto;
  cursor: crosshair;
}

#v-ruler {
  position: fixed;
  left: 0; top: ${RULER_THICKNESS}px;
  width: ${RULER_THICKNESS}px;
  z-index: 3;
  pointer-events: auto;
  cursor: crosshair;
}

#guides-layer {
  position: fixed;
  top: 0; left: 0;
  width: 100vw; height: 100vh;
  pointer-events: none;
  z-index: 2;
  overflow: visible;
}

.guide {
  position: fixed;
  pointer-events: auto;
  --guide-color: #e74c3c;
}

.guide::after {
  content: '';
  position: absolute;
  background: var(--guide-color);
}

.guide.horizontal {
  left: ${RULER_THICKNESS}px;
  right: 0;
  height: 8px;
  transform: translateY(-4px);
  cursor: ns-resize;
}

.guide.horizontal::after {
  left: 0; right: 0;
  height: var(--guide-line-width, 1px);
  top: calc(4px - var(--guide-line-width, 1px) / 2);
}

.guide.vertical {
  top: ${RULER_THICKNESS}px;
  bottom: 0;
  width: 8px;
  transform: translateX(-4px);
  cursor: ew-resize;
}

.guide.vertical::after {
  top: 0; bottom: 0;
  width: var(--guide-line-width, 1px);
  left: calc(4px - var(--guide-line-width, 1px) / 2);
}

.guide-label {
  position: absolute;
  background: rgba(0,0,0,0.65);
  color: #fff;
  font: 9px/1.4 system-ui, sans-serif;
  padding: 1px 3px;
  border-radius: 2px;
  pointer-events: none;
  white-space: nowrap;
  user-select: none;
}

.guide.horizontal .guide-label { top: 5px; left: 4px; }
.guide.vertical   .guide-label { left: 5px; top: 4px; }

.drag-preview {
  position: fixed;
  pointer-events: none;
  z-index: 5;
}

.drag-preview.horizontal {
  left: ${RULER_THICKNESS}px; right: 0;
  height: 0;
  border-top: 1px dashed #aaa;
}

.drag-preview.vertical {
  top: ${RULER_THICKNESS}px; bottom: 0;
  width: 0;
  border-left: 1px dashed #aaa;
}

.drag-preview.hidden { display: none; }

#guide-color-input {
  position: fixed;
  opacity: 0;
  width: 1px; height: 1px;
  pointer-events: auto;
  z-index: 10;
}
`;

// ─── Section 2: UnitConverter ─────────────────────────────────────────────────

class UnitConverter {
  getRootFontSize() {
    return parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  }

  format(docPos, unit, axis) {
    switch (unit) {
      case 'rem': return (docPos / this.getRootFontSize()).toFixed(2) + 'rem';
      case 'em':  return (docPos / this.getRootFontSize()).toFixed(2) + 'em';
      case '%': {
        const base = axis === 'x'
          ? (document.documentElement.scrollWidth || 1)
          : (document.documentElement.scrollHeight || 1);
        return (docPos / base * 100).toFixed(1) + '%';
      }
      default: return Math.round(docPos) + 'px';
    }
  }

  getMinorTickPx(unit, axis) {
    switch (unit) {
      case 'rem':
      case 'em':  return this.getRootFontSize();
      case '%':
        return axis === 'x'
          ? (document.documentElement.clientWidth || 100) / 100
          : (document.documentElement.clientHeight || 100) / 100;
      default: return 10;
    }
  }

  getMajorTickPx(unit, axis) {
    return this.getMinorTickPx(unit, axis) * 5;
  }
}

// ─── Section 3: Ruler ─────────────────────────────────────────────────────────

class Ruler {
  constructor(canvas, orientation) {
    this._canvas = canvas;
    this._orientation = orientation;
    this._ctx = canvas.getContext('2d');
    this._cssW = 0;
    this._cssH = 0;
    this._dpr = 1;
  }

  resize(vw, vh) {
    const cssW = this._orientation === 'horizontal' ? vw - RULER_THICKNESS : RULER_THICKNESS;
    const cssH = this._orientation === 'horizontal' ? RULER_THICKNESS : vh - RULER_THICKNESS;
    const dpr  = Math.ceil(window.devicePixelRatio || 1);

    if (this._cssW === cssW && this._cssH === cssH && this._dpr === dpr) return false;

    this._cssW = cssW;
    this._cssH = cssH;
    this._dpr  = dpr;

    this._canvas.width  = cssW * dpr;
    this._canvas.height = cssH * dpr;
    this._canvas.style.width  = cssW + 'px';
    this._canvas.style.height = cssH + 'px';
    this._ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return true;
  }

  draw(scrollOffset, unit, converter) {
    const ctx   = this._ctx;
    const isH   = this._orientation === 'horizontal';
    const size  = isH ? this._cssW : this._cssH;
    const thick = RULER_THICKNESS;
    const axis  = isH ? 'x' : 'y';

    if (size <= 0) return;

    ctx.clearRect(0, 0, this._cssW, this._cssH);

    // Background
    ctx.fillStyle = '#f0f0f0';
    ctx.fillRect(0, 0, this._cssW, this._cssH);

    // Border line along the inner edge
    ctx.fillStyle = '#bbb';
    if (isH) {
      ctx.fillRect(0, thick - 1, this._cssW, 1);
    } else {
      ctx.fillRect(thick - 1, 0, 1, this._cssH);
    }

    const minorPx = converter.getMinorTickPx(unit, axis);
    if (minorPx < 1) return;

    const firstTickIndex = Math.ceil(scrollOffset / minorPx);
    const lastDocPos     = scrollOffset + size + minorPx;

    ctx.font = '8px system-ui, sans-serif';

    for (let i = firstTickIndex; ; i++) {
      const docPos    = i * minorPx;
      if (docPos > lastDocPos) break;

      const screenPos = docPos - scrollOffset;
      if (screenPos < -1 || screenPos > size + 1) continue;

      const isMajor  = i % 5 === 0;
      const tickLen  = isMajor ? 10 : (i % 2 === 0 ? 6 : 3);
      const sp       = Math.round(screenPos);

      ctx.fillStyle = '#999';
      if (isH) {
        ctx.fillRect(sp, thick - tickLen, 1, tickLen);
        if (isMajor && screenPos > 2) {
          ctx.fillStyle = '#555';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          ctx.fillText(converter.format(docPos, unit, axis), sp + 2, 1);
        }
      } else {
        ctx.fillRect(thick - tickLen, sp, tickLen, 1);
        if (isMajor && screenPos > 8) {
          ctx.save();
          ctx.fillStyle = '#555';
          ctx.translate(thick / 2, sp);
          ctx.rotate(-Math.PI / 2);
          ctx.textAlign = 'center';
          ctx.textBaseline = 'alphabetic';
          ctx.fillText(converter.format(docPos, unit, axis), 0, 0);
          ctx.restore();
        }
      }
    }
  }
}

// ─── Section 4: GuideManager ──────────────────────────────────────────────────

class GuideManager {
  constructor(guidesLayer) {
    this._layer     = guidesLayer;
    this._guides    = [];
    this._converter = new UnitConverter();
    this.onCreate   = null; // (guide) => void — set by owner
  }

  create(type, docPos, color, id) {
    const guideId = id || ('g_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8));

    const el = document.createElement('div');
    el.className = 'guide ' + type;
    el.dataset.id = guideId;
    el.style.setProperty('--guide-color', color);

    const label = document.createElement('span');
    label.className = 'guide-label';
    el.appendChild(label);

    this._layer.appendChild(el);

    const guide = { id: guideId, type, docPos, color, el, label };
    this._guides.push(guide);

    if (this.onCreate) this.onCreate(guide);
    return guide;
  }

  remove(id) {
    const idx = this._guides.findIndex(g => g.id === id);
    if (idx === -1) return;
    this._guides[idx].el.remove();
    this._guides.splice(idx, 1);
  }

  updateDocPos(id, docPos) {
    const guide = this._guides.find(g => g.id === id);
    if (guide) guide.docPos = docPos;
  }

  updateColor(id, color) {
    const guide = this._guides.find(g => g.id === id);
    if (!guide) return;
    guide.color = color;
    guide.el.style.setProperty('--guide-color', color);
  }

  clearAll() {
    for (const g of this._guides) g.el.remove();
    this._guides = [];
  }

  syncPositions(scrollX, scrollY) {
    for (const guide of this._guides) {
      if (guide.type === 'horizontal') {
        const top = guide.docPos - scrollY + RULER_THICKNESS;
        guide.el.style.top = top + 'px';
        guide.el.style.visibility = top < RULER_THICKNESS ? 'hidden' : 'visible';
      } else {
        const left = guide.docPos - scrollX + RULER_THICKNESS;
        guide.el.style.left = left + 'px';
        guide.el.style.visibility = left < RULER_THICKNESS ? 'hidden' : 'visible';
      }
    }
  }

  updateAllLabels(unit) {
    for (const guide of this._guides) {
      guide.label.textContent = this._formatLabel(guide, unit);
    }
  }

  updateLabel(id, unit) {
    const guide = this._guides.find(g => g.id === id);
    if (guide) guide.label.textContent = this._formatLabel(guide, unit);
  }

  _formatLabel(guide, unit) {
    const axis = guide.type === 'horizontal' ? 'y' : 'x';
    return this._converter.format(guide.docPos, unit, axis);
  }

  toSerializable() {
    return this._guides.map(({ id, type, docPos, color }) => ({ id, type, docPos, color }));
  }

  loadFrom(arr, scrollX, scrollY) {
    this.clearAll();
    for (const d of arr) {
      this.create(d.type, d.docPos, d.color, d.id);
    }
    this.syncPositions(scrollX, scrollY);
  }

  find(id) { return this._guides.find(g => g.id === id); }

  get count() { return this._guides.length; }
}

// ─── Section 5: DragController ────────────────────────────────────────────────

class DragController {
  constructor(shadowRoot, hCanvas, vCanvas, guideManager, getScrollPos, getState) {
    this._shadow      = shadowRoot;
    this._hCanvas     = hCanvas;
    this._vCanvas     = vCanvas;
    this._gm          = guideManager;
    this._getScrollPos = getScrollPos;
    this._getState    = getState;
    this._state       = 'IDLE';
    this._activeId    = null;
    this._preview     = null;
    this._captureDiv  = null;
    this._cursorStyle = null;
  }

  init() {
    this._preview = this._shadow.getElementById('drag-preview');

    this._hCanvas.addEventListener('mousedown', (e) => this._onRulerDown('horizontal', e));
    this._vCanvas.addEventListener('mousedown', (e) => this._onRulerDown('vertical', e));

    this._onMove = this._onMove.bind(this);
    this._onUp   = this._onUp.bind(this);
  }

  bindGuide(guide) {
    guide.el.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();
      const cursor = guide.type === 'horizontal' ? 'ns-resize' : 'ew-resize';
      this._state    = 'DRAGGING_EXISTING';
      this._activeId = guide.id;
      this._startCapture(cursor);
      window.addEventListener('mousemove', this._onMove);
      window.addEventListener('mouseup', this._onUp);
    });
  }

  get isDragging() { return this._state !== 'IDLE'; }

  _onRulerDown(type, e) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    this._state = type === 'horizontal' ? 'DRAGGING_NEW_H' : 'DRAGGING_NEW_V';

    this._preview.className = 'drag-preview ' + type;
    if (type === 'horizontal') {
      this._preview.style.top  = e.clientY + 'px';
    } else {
      this._preview.style.left = e.clientX + 'px';
    }

    const cursor = type === 'horizontal' ? 'ns-resize' : 'ew-resize';
    this._startCapture(cursor);
    window.addEventListener('mousemove', this._onMove);
    window.addEventListener('mouseup',   this._onUp);
  }

  _onMove(e) {
    const { scrollX, scrollY } = this._getScrollPos();

    if (this._state === 'DRAGGING_NEW_H') {
      this._preview.style.top = Math.max(RULER_THICKNESS, e.clientY) + 'px';

    } else if (this._state === 'DRAGGING_NEW_V') {
      this._preview.style.left = Math.max(RULER_THICKNESS, e.clientX) + 'px';

    } else if (this._state === 'DRAGGING_EXISTING') {
      const guide = this._gm.find(this._activeId);
      if (!guide) return;
      const docPos = guide.type === 'horizontal'
        ? Math.max(0, e.clientY - RULER_THICKNESS + scrollY)
        : Math.max(0, e.clientX - RULER_THICKNESS + scrollX);
      this._gm.updateDocPos(this._activeId, docPos);
      this._gm.syncPositions(scrollX, scrollY);
      this._gm.updateLabel(this._activeId, this._getState().unit);
    }
  }

  _onUp(e) {
    window.removeEventListener('mousemove', this._onMove);
    window.removeEventListener('mouseup',   this._onUp);
    this._stopCapture();

    const { scrollX, scrollY } = this._getScrollPos();
    const state = this._getState();

    if (this._state === 'DRAGGING_NEW_H') {
      this._preview.className = 'drag-preview hidden';
      if (e.clientY > RULER_THICKNESS) {
        const docPos = e.clientY - RULER_THICKNESS + scrollY;
        const guide  = this._gm.create('horizontal', docPos, state.defaultColor);
        this._gm.syncPositions(scrollX, scrollY);
        this._gm.updateLabel(guide.id, state.unit);
        state.onGuidesChanged();
      }

    } else if (this._state === 'DRAGGING_NEW_V') {
      this._preview.className = 'drag-preview hidden';
      if (e.clientX > RULER_THICKNESS) {
        const docPos = e.clientX - RULER_THICKNESS + scrollX;
        const guide  = this._gm.create('vertical', docPos, state.defaultColor);
        this._gm.syncPositions(scrollX, scrollY);
        this._gm.updateLabel(guide.id, state.unit);
        state.onGuidesChanged();
      }

    } else if (this._state === 'DRAGGING_EXISTING') {
      const guide = this._gm.find(this._activeId);
      if (guide) {
        const overHRuler = guide.type === 'horizontal' && e.clientY <= RULER_THICKNESS;
        const overVRuler = guide.type === 'vertical'   && e.clientX <= RULER_THICKNESS;
        if (overHRuler || overVRuler) {
          this._gm.remove(this._activeId);
        }
        state.onGuidesChanged();
      }
      this._activeId = null;
    }

    this._state = 'IDLE';
  }

  _startCapture(cursor) {
    const div = document.createElement('div');
    div.style.cssText = `position:fixed;inset:0;z-index:8000;pointer-events:auto;cursor:${cursor}`;
    this._shadow.appendChild(div);
    this._captureDiv = div;

    const s = document.createElement('style');
    s.id = '__ruler_cursor_override';
    s.textContent = `*{cursor:${cursor}!important}`;
    document.head.appendChild(s);
    this._cursorStyle = s;
  }

  _stopCapture() {
    if (this._captureDiv)  { this._captureDiv.remove();  this._captureDiv = null; }
    if (this._cursorStyle) { this._cursorStyle.remove(); this._cursorStyle = null; }
  }
}

// ─── Section 6: ScrollHandler ─────────────────────────────────────────────────

class ScrollHandler {
  constructor(callback) {
    this._cb    = callback;
    this._rafId = null;
    this._schedule = this._schedule.bind(this);
    this._flush    = this._flush.bind(this);
  }

  start() {
    window.addEventListener('scroll', this._schedule, { passive: true });
    window.addEventListener('resize', this._schedule, { passive: true });
    this._flush();
  }

  stop() {
    window.removeEventListener('scroll', this._schedule);
    window.removeEventListener('resize', this._schedule);
    if (this._rafId) { cancelAnimationFrame(this._rafId); this._rafId = null; }
  }

  _schedule() {
    if (this._rafId) return;
    this._rafId = requestAnimationFrame(this._flush);
  }

  _flush() {
    this._rafId = null;
    this._cb(window.scrollX, window.scrollY, window.innerWidth, window.innerHeight);
  }
}

// ─── Section 7: RulerOverlay ──────────────────────────────────────────────────

class RulerOverlay {
  constructor() {
    this._host          = null;
    this._shadow        = null;
    this._hRuler        = null;
    this._vRuler        = null;
    this._guideManager  = null;
    this._dragCtrl      = null;
    this._scrollHandler = null;
    this._converter     = new UnitConverter();
    this._settings      = { ...DEFAULT_SETTINGS };
    this._lastUrl       = getUrlKey();
  }

  async init() {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      this._onMessage(msg, sendResponse);
      return true;
    });

    const stored = await chrome.storage.local.get(STORAGE_SETTINGS_KEY);
    if (stored[STORAGE_SETTINGS_KEY]) {
      Object.assign(this._settings, stored[STORAGE_SETTINGS_KEY]);
    }

    this._buildShadowDOM();
    await this._loadGuidesForCurrentUrl();

    if (this._settings.enabled) this._show();

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes[STORAGE_SETTINGS_KEY]) {
        this._applySettings(changes[STORAGE_SETTINGS_KEY].newValue);
      }
      if (changes[STORAGE_GUIDES_KEY] && !this._dragCtrl.isDragging) {
        const all  = changes[STORAGE_GUIDES_KEY].newValue || {};
        const mine = all[getUrlKey()] || [];
        this._guideManager.loadFrom(mine, window.scrollX, window.scrollY);
        this._guideManager.updateAllLabels(this._settings.unit);
      }
    });

    setInterval(() => {
      const cur = getUrlKey();
      if (cur !== this._lastUrl) {
        this._lastUrl = cur;
        this._loadGuidesForCurrentUrl();
      }
    }, 500);
  }

  _buildShadowDOM() {
    this._host = document.createElement('div');
    this._host.id = 'ruler-overlay-root';
    this._host.style.cssText = [
      'position:fixed!important',
      'top:0!important',
      'left:0!important',
      'width:0!important',
      'height:0!important',
      'z-index:2147483647!important',
      'pointer-events:none!important',
      'overflow:visible!important',
      'display:none',
    ].join(';');
    this._host.style.setProperty('--guide-line-width', (this._settings.lineWidth || 1) + 'px');
    document.documentElement.appendChild(this._host);

    this._shadow = this._host.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = SHADOW_CSS;
    this._shadow.appendChild(style);

    const corner = document.createElement('div');
    corner.id = 'corner';
    this._shadow.appendChild(corner);

    const hCanvas = document.createElement('canvas');
    hCanvas.id = 'h-ruler';
    this._shadow.appendChild(hCanvas);

    const vCanvas = document.createElement('canvas');
    vCanvas.id = 'v-ruler';
    this._shadow.appendChild(vCanvas);

    const guidesLayer = document.createElement('div');
    guidesLayer.id = 'guides-layer';
    this._shadow.appendChild(guidesLayer);

    const preview = document.createElement('div');
    preview.id = 'drag-preview';
    preview.className = 'drag-preview hidden';
    this._shadow.appendChild(preview);

    const colorInput = document.createElement('input');
    colorInput.type = 'color';
    colorInput.id = 'guide-color-input';
    this._shadow.appendChild(colorInput);

    colorInput.addEventListener('input', (e) => {
      const id = e.target.dataset.targetGuide;
      if (id) {
        this._guideManager.updateColor(id, e.target.value);
        this._saveGuides();
      }
    });

    this._hRuler = new Ruler(hCanvas, 'horizontal');
    this._vRuler = new Ruler(vCanvas, 'vertical');

    this._guideManager = new GuideManager(guidesLayer);
    this._guideManager.onCreate = (guide) => {
      this._dragCtrl.bindGuide(guide);
      guide.el.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        const ci = this._shadow.getElementById('guide-color-input');
        ci.value = guide.color;
        ci.style.left = e.clientX + 'px';
        ci.style.top  = e.clientY + 'px';
        ci.dataset.targetGuide = guide.id;
        ci.click();
      });
    };

    const getScrollPos   = () => ({ scrollX: window.scrollX, scrollY: window.scrollY });
    const getState       = () => ({
      unit: this._settings.unit,
      defaultColor: this._settings.defaultColor,
      onGuidesChanged: () => this._saveGuides(),
    });

    this._dragCtrl = new DragController(
      this._shadow, hCanvas, vCanvas,
      this._guideManager, getScrollPos, getState
    );
    this._dragCtrl.init();

    this._scrollHandler = new ScrollHandler((sx, sy, vw, vh) => {
      this._hRuler.resize(vw, vh);
      this._vRuler.resize(vw, vh);
      this._hRuler.draw(sx, this._settings.unit, this._converter);
      this._vRuler.draw(sy, this._settings.unit, this._converter);
      this._guideManager.syncPositions(sx, sy);
    });
  }

  _show() {
    this._host.style.display = '';
    this._scrollHandler.start();
  }

  _hide() {
    this._host.style.display = 'none';
    this._scrollHandler.stop();
  }

  async _loadGuidesForCurrentUrl() {
    const stored = await chrome.storage.local.get(STORAGE_GUIDES_KEY);
    const all    = stored[STORAGE_GUIDES_KEY] || {};
    const mine   = all[getUrlKey()] || [];
    this._guideManager.loadFrom(mine, window.scrollX, window.scrollY);
    this._guideManager.updateAllLabels(this._settings.unit);
  }

  async _saveGuides() {
    const stored = await chrome.storage.local.get(STORAGE_GUIDES_KEY);
    const all    = stored[STORAGE_GUIDES_KEY] || {};
    all[getUrlKey()] = this._guideManager.toSerializable();
    await chrome.storage.local.set({ [STORAGE_GUIDES_KEY]: all });
  }

  async _saveSettings() {
    await chrome.storage.local.set({ [STORAGE_SETTINGS_KEY]: { ...this._settings } });
  }

  _applySettings(s) {
    const wasEnabled = this._settings.enabled;
    Object.assign(this._settings, s);
    if (s.enabled !== undefined && s.enabled !== wasEnabled) {
      if (s.enabled) this._show(); else this._hide();
    }
    if (s.unit !== undefined) {
      this._hRuler.draw(window.scrollX, s.unit, this._converter);
      this._vRuler.draw(window.scrollY, s.unit, this._converter);
      this._guideManager.updateAllLabels(s.unit);
    }
    if (s.lineWidth !== undefined) {
      this._host.style.setProperty('--guide-line-width', s.lineWidth + 'px');
    }
  }

  _onMessage(msg, sendResponse) {
    switch (msg.action) {
      case 'setEnabled':
        this._settings.enabled = msg.value;
        if (msg.value) this._show(); else this._hide();
        this._saveSettings();
        sendResponse({ ok: true });
        break;

      case 'setUnit':
        this._settings.unit = msg.value;
        this._hRuler.draw(window.scrollX, msg.value, this._converter);
        this._vRuler.draw(window.scrollY, msg.value, this._converter);
        this._guideManager.updateAllLabels(msg.value);
        this._saveSettings();
        sendResponse({ ok: true });
        break;

      case 'setDefaultColor':
        this._settings.defaultColor = msg.value;
        this._saveSettings();
        sendResponse({ ok: true });
        break;

      case 'setLineWidth':
        this._settings.lineWidth = msg.value;
        this._host.style.setProperty('--guide-line-width', msg.value + 'px');
        this._saveSettings();
        sendResponse({ ok: true });
        break;

      case 'clearGuides':
        this._guideManager.clearAll();
        this._saveGuides();
        sendResponse({ ok: true });
        break;

      case 'getState':
        sendResponse({
          enabled:      this._settings.enabled,
          unit:         this._settings.unit,
          defaultColor: this._settings.defaultColor,
          lineWidth:    this._settings.lineWidth,
          guideCount:   this._guideManager ? this._guideManager.count : 0,
          urlKey:       getUrlKey(),
        });
        break;

      default:
        sendResponse({ ok: false, error: 'unknown action' });
    }
  }
}

// ─── Section 8: Bootstrap ─────────────────────────────────────────────────────

if (!window.__rulerOverlayActive) {
  window.__rulerOverlayActive = true;
  const overlay = new RulerOverlay();
  overlay.init().catch(console.error);
}
