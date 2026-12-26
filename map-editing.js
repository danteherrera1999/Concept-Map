// Track map edits separately from navigation, selection and personal preferences.
// The active snapshot doubles as an exact content check when reloading this tab.
class MapHistory {
  key = 'conceptMap.history.v1';
  entries = [];
  index = 0;
  dirty = false;
  typing = false;

  reset(resume = false) {
    const current = nodeBox.serialize(false);
    this.entries = [current];
    this.index = 0;
    if (resume) {
      try {
        const saved = JSON.parse(sessionStorage.getItem(this.key));
        if (
          Number.isInteger(saved?.index) &&
          Array.isArray(saved.entries) &&
          saved.entries[saved.index] === current &&
          saved.entries.every((s) => typeof s === 'string')
        ) {
          this.entries = saved.entries;
          this.index = saved.index;
        }
      } catch {
        // Storage can be unavailable. In-memory undo still works.
      }
    }
    this.typing = false;
    this.dirty = true;
    this.updateButtons();
  }

  updateButtons() {
    $('undo').disabled = !this.typing && this.index === 0;
    $('redo').disabled = this.typing || this.index === this.entries.length - 1;
  }

  // Text controls retain native undo while focused. Commit one edit on blur.
  textInput() {
    this.typing = true;
    this.updateButtons();
    scheduleSave();
  }

  record() {
    this.typing = false;
    const next = nodeBox.serialize(false);
    if (next !== this.entries[this.index]) {
      this.entries.splice(this.index + 1);
      this.entries.push(next);
      // Bound the chain by action count and size, retaining at least one undo in memory.
      let size = this.entries.reduce((sum, entry) => sum + entry.length, 0);
      while (this.entries.length > 51 || (size > 1800000 && this.entries.length > 2)) {
        size -= this.entries.shift().length;
      }
      this.index = this.entries.length - 1;
      this.dirty = true;
    }
    this.updateButtons();
  }

  persist() {
    if (!this.dirty) return;
    this.dirty = false;
    try {
      if (this.entries.length === 1) sessionStorage.removeItem(this.key);
      else sessionStorage.setItem(this.key, JSON.stringify({ entries: this.entries, index: this.index }));
    } catch {
      // A quota failure must never keep the active map from saving.
      try {
        sessionStorage.removeItem(this.key);
      } catch {}
    }
  }

  step(direction) {
    if (this.typing) this.record();
    const next = this.index + direction;
    if (!this.entries[next]) {
      notify(direction < 0 ? 'Nothing to undo' : 'Nothing to redo');
      return;
    }

    const openId = nodeInputMenu.current?.id;
    const selected = nodeBox.selectedNodes.map((n) => n.id);
    const wasEmpty = !nodeBox.nodes.length;
    dismiss();
    const snapshot = JSON.parse(this.entries[next]);
    snapshot.settings.pan = nodeBox.pan;
    snapshot.settings.scaleFactor = nodeBox.scaleFactor;
    nodeBox.loadAllData(JSON.stringify(snapshot), 'restore');
    if (wasEmpty && !nodeBox.nodes.some(inView)) fitMap();
    const open = nodeBox.getNodeById(openId);
    if (open) nodeInputMenu.populate(open.nodeData, false);
    nodeBox.selectNodes(selected.map((id) => nodeBox.getNodeById(id)).filter(Boolean));
    this.index = next;
    this.dirty = true;
    this.updateButtons();
    scheduleSave();
  }
}

const mapHistory = new MapHistory();

// Use the rendered Béziers in canvas coordinates. Sample along the entire
// pointer segment so a fast sweep still hits lines between mouse events.
function enableEdgeCutting(canvas) {
  const hit = document.createElement('canvas').getContext('2d');
  const radius = 4;
  hit.lineWidth = 2 * radius;
  hit.lineCap = 'round';
  let suppressMenu = false;

  // Browsers dispatch contextmenu on either press or release.
  canvas.addEventListener(
    'contextmenu',
    (e) => {
      if (!suppressMenu || e.button !== 2) return;
      e.preventDefault();
      e.stopPropagation();
    },
    true,
  );

  canvas.addEventListener(
    'mousedown',
    (e) => {
      suppressMenu = e.button === 2 && (e.ctrlKey || e.metaKey) && !e.target.closest('#toolbar');
      if (!suppressMenu) return;
      e.stopPropagation();
      e.preventDefault();
      document.activeElement.blur();
      const candidates = nodeBox.edges.map(({ edge }) => ({
        edge,
        box: edge.path.getBBox(),
        curve: new Path2D(edge.path.getAttribute('d')),
      }));
      const crossed = new Set();
      const trail = document.createElementNS(svgNS, 'polyline');
      trail.classList.add('cutTrail');
      nodeBox.edgeBox.append(trail);
      canvas.classList.add('cutting');
      let [x, y] = nodeBox.local(e);
      const width = canvas.clientWidth,
        height = canvas.clientHeight;

      function sweep(event) {
        const [u, v] = nodeBox.local(event);
        const point = nodeBox.edgeBox.createSVGPoint();
        point.x = u;
        point.y = v;
        trail.points.appendItem(point);
        const steps = Math.max(1, Math.ceil(Math.hypot(u - x, v - y) / radius));
        for (const { edge, box, curve } of candidates) {
          if (
            crossed.has(edge) ||
            Math.max(x, u) < box.x - radius ||
            Math.min(x, u) > box.x + box.width + radius ||
            Math.max(y, v) < box.y - radius ||
            Math.min(y, v) > box.y + box.height + radius
          )
            continue;
          for (let i = 0; i <= steps; i++) {
            const px = x + ((u - x) * i) / steps;
            const py = y + ((v - y) * i) / steps;
            if (px < 0 || py < 0 || px > width || py > height) continue;
            if (hit.isPointInStroke(curve, px, py)) {
              crossed.add(edge);
              edge.path.classList.add('crossed');
              break;
            }
          }
        }
        x = u;
        y = v;
      }

      const listeners = new AbortController();
      const options = { signal: listeners.signal, capture: true };
      function finish(commit) {
        listeners.abort();
        trail.remove();
        canvas.classList.remove('cutting');
        for (const edge of crossed) edge.path.classList.remove('crossed');
        if (commit && crossed.size) {
          nodeBox.removeEdges(crossed);
          notify(`Cut ${crossed.size} connection${crossed.size === 1 ? '' : 's'} · Ctrl+Z to undo`);
        }
      }

      sweep(e);
      document.addEventListener('mousemove', sweep, options);
      document.addEventListener(
        'mouseup',
        (event) => {
          if (event.button !== 2) return;
          sweep(event);
          finish(true);
        },
        options,
      );
      document.addEventListener(
        'keydown',
        (event) => {
          event.stopPropagation();
          if (event.key === 'Escape') finish(false);
        },
        options,
      );
      window.addEventListener('blur', () => finish(false), options);
      canvas.addEventListener(
        'wheel',
        (event) => {
          event.preventDefault();
          event.stopPropagation();
        },
        { ...options, passive: false },
      );
    },
    true,
  );
}
