// UI commands and view state. Only map data goes into exported files.
const filters = new Set();
const canvas = nodeBox.element;
const modal = $('modal');
let lastMousePos = [0, 0];
let ready = false,
  saveTimer,
  toastTimer,
  pinned = true,
  holdingAlt = false;

function icon(name) {
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(svgNS, 'use');
  use.setAttribute('href', 'assets/icons.svg#' + name);
  svg.append(use);
  return svg;
}
document.querySelectorAll('[data-icon]').forEach((el) => el.prepend(icon(el.dataset.icon)));

function button(text, click, symbol, title) {
  const el = document.createElement('button');
  el.type = 'button';
  el.textContent = text;
  el.onclick = click;
  if (symbol) el.prepend(icon(symbol));
  if (title) el.title = title;
  return el;
}
function notify(message) {
  clearTimeout(toastTimer);
  $('toast').hidden = false;
  $('toast').textContent = message;
  toastTimer = setTimeout(() => ($('toast').hidden = true), 3500);
}
function changed() {
  if (!ready) return;
  mapHistory.record();
  scheduleSave();
}
function scheduleSave() {
  if (!ready) return;
  clearTimeout(saveTimer);
  $('save').querySelector('span').textContent = 'Saving…';
  saveTimer = setTimeout(save, 250);
}
function save() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (ready) {
    nodeBox.saveNodeData();
    mapHistory.persist();
  }
}
function finishTextEdit() {
  if (mapHistory.typing) changed();
}
document.addEventListener('focusout', finishTextEdit);
window.addEventListener('pagehide', () => {
  finishTextEdit();
  if (saveTimer) save();
});
$('save').onclick = save;
$('mapNameInput').oninput = () => mapHistory.textInput();
$('undo').onclick = () => mapHistory.step(-1);
$('redo').onclick = () => mapHistory.step(1);
enableEdgeCutting(canvas);
$('mapNameInput').onkeydown = (e) => {
  if (e.key === 'Enter') e.target.blur();
};
$('fileInput').onchange = nodeBox.loadFromFile;
$('importButton').onclick = () => $('fileInput').click();
$('exportButton').onclick = nodeBox.exportNodeData;
$('deleteAllButton').onclick = () => replaceMap(() => nodeBox.loadAllData(emptyConfig, 'clear'), true);
$('gridSnapButton').onclick = () => {
  $('gridSnapButton').setAttribute('aria-pressed', (nodeBox.snapNodes = !nodeBox.snapNodes));
  changed();
};
$('sidebarToggle').onclick = () => {
  document.body.classList.toggle('collapsed');
  if (innerWidth < 860) nodeInputMenu.handleSubmit();
};
$('close').onclick = nodeInputMenu.handleSubmit;
$('expand').onclick = () => {
  $('nodeMenu').classList.remove('floating');
  $('nodeMenu').style.removeProperty('left');
  $('nodeMenu').style.removeProperty('top');
  const expanded = $('nodeMenu').classList.toggle('expanded');
  $('expand').title = expanded ? 'Restore panel' : 'Expand editor';
  $('expand').replaceChildren(icon(expanded ? 'shrink' : 'expand'));
};
$('more').onclick = () =>
  menu($('more'), [
    ['Edit title', () => $('nameInputField').lastElementChild.click(), 'pencil'],
    [
      'Dock panel',
      () => {
        $('nodeMenu').classList.remove('floating');
        $('nodeMenu').style.removeProperty('top');
        $('nodeMenu').style.removeProperty('left');
      },
      'panel-left',
    ],
    ['Center node', () => nodeBox.centerOnNode(nodeInputMenu.current.id), 'focus'],
    [
      'Highlight prerequisite chain',
      () => nodeBox.selectPrerequisites(nodeInputMenu.current.id),
      'route',
    ],
    ['Delete node', () => confirmDelete([nodeInputMenu.current.id]), 'trash-2'],
  ]);
$('mapActions').onclick = () =>
  menu($('mapActions'), [
    ['Rename map', () => $('mapNameInput').select(), 'pencil'],
    ['New map', () => $('deleteAllButton').click(), 'plus'],
    ['Import', () => $('importButton').click(), 'upload'],
    ['Export', nodeBox.exportNodeData, 'download'],
  ]);

function chip(tag) {
  const el = document.createElement('span');
  el.className = 'chip';
  el.textContent = tag;
  return el;
}
function styleChip(el, type, color) {
  if (type === 'text') el.style.color = color;
  else el.style.setProperty(type === 'border' ? '--outline' : '--tint', color);
}
function refreshFilters() {
  const tags = nodeBox.getAllTags();
  const order = nodeBox.rules.filter((r) => r.ruleType === 'tag').map((r) => r.target);
  const rank = (tag) => (order.includes(tag) ? order.indexOf(tag) : order.length);
  tags.sort((a, b) => rank(a) - rank(b));
  for (const tag of filters) if (!tags.includes(tag)) filters.delete(tag);
  $('filters').replaceChildren();
  if (!tags.length) $('filters').textContent = 'Add tags in node details';
  for (const tag of tags) {
    const row = button(
      '',
      () => {
        if (filters.has(tag)) filters.delete(tag);
        else filters.add(tag);
        refreshFilters();
      },
      'tag',
      'Highlight ' + tag,
    );
    const rule = nodeBox.rules.find((r) => !r.hidden && r.ruleType === 'tag' && r.target === tag);
    const label = document.createElement('span');
    label.textContent = tag;
    const count = document.createElement('small');
    count.textContent = nodeBox.nodes.filter((n) => n.nodeData.tags.includes(tag)).length;
    row.append(label, count);
    row.style.setProperty('--tint', rule?.style || '#aab4c3');
    row.setAttribute('aria-pressed', filters.has(tag));
    $('filters').append(row);
  }
  $('resetFilters').hidden = !filters.size;
  const current = nodeInputMenu.current?.id;
  for (const node of nodeBox.nodes) {
    node.element.classList.toggle('current', node.id === current);
    node.element.classList.toggle('dim', !!filters.size && !node.nodeData.tags.some((t) => filters.has(t)));
  }
  for (const { edge, lid, hid } of nodeBox.edges) {
    edge.path.classList.toggle('active', current === lid || current === hid);
    edge.path.classList.toggle(
      'dim',
      !!filters.size && [lid, hid].every((id) => nodeBox.getNodeById(id).element.classList.contains('dim')),
    );
  }
  $('empty').hidden = !!nodeBox.nodes.length;
  $('stats').textContent = nodeBox.nodes.length + ' nodes  ·  ' + nodeBox.edges.length + ' connections';
  drawOverview();
}
$('resetFilters').onclick = () => {
  filters.clear();
  refreshFilters();
};
function showTags() {
  const visible = pinned !== holdingAlt;
  canvas.classList.toggle('showTags', visible);
  $('showTags').setAttribute('aria-pressed', visible);
}
$('showTags').onclick = () => {
  pinned = !pinned;
  savePreferences();
  showTags();
};

function showPopup(el, x, y) {
  el.style.display = 'block';
  el.style.left = Math.max(6, Math.min(innerWidth - el.offsetWidth - 6, x)) + 'px';
  el.style.top = Math.max(6, Math.min(innerHeight - el.offsetHeight - 6, y)) + 'px';
}
function menu(anchor, items) {
  const rect = anchor.getBoundingClientRect();
  $('popup').replaceChildren(...items.map((item) => button(...item)));
  showPopup($('popup'), rect.left, rect.bottom + 6);
}
function dismiss() {
  rcMenu.close();
  $('popup').style.display = 'none';
}
document.addEventListener('mousedown', (e) => {
  if (!e.target.closest('.popup')) dismiss();
});
document.addEventListener('click', (e) => {
  if (e.target.closest('.popup')) dismiss();
});
document.querySelectorAll('dialog').forEach((el) => {
  el.querySelector('.dismiss').onclick = () => el.close();
  el.onclick = (e) => {
    if (e.target === el) el.close();
  };
});
function dialog(title, ...content) {
  modal.querySelector('span').textContent = title;
  $('modalContent').replaceChildren(...content);
  modal.showModal();
}
function confirmAction(title, text, action, label) {
  const buttons = document.createElement('div');
  buttons.className = 'actions';
  buttons.append(
    button('Cancel', () => modal.close()),
    button(label, () => {
      modal.close();
      action();
    }),
  );
  buttons.lastChild.className = 'danger';
  dialog(title, text, buttons);
}
function confirmDelete(ids) {
  confirmAction(
    'Delete ' + (ids.length === 1 ? 'node' : ids.length + ' nodes') + '?',
    'This will remove the notes and their connections.',
    () => nodeBox.removeNodes(ids),
    'Delete',
  );
}
function replaceMap(load, clear = false) {
  const apply = async () => {
    try {
      await load();
      if (innerWidth < 860) document.body.classList.add('collapsed');
      scheduleSave();
    } catch (error) {
      console.warn(error);
      notify('Could not open this map. Check the JSON file or example.');
    }
  };
  if (!nodeBox.nodes.length) return apply();
  confirmAction(
    clear ? 'Clear map?' : 'Replace this map?',
    'This replaces the map saved in this browser. Export a copy first if you want to keep it.',
    apply,
    clear ? 'Clear map' : 'Replace',
  );
}
const examples = [
  'Quantum Mechanics',
  'STEM',
  'Mathematics For Physics',
  'Introduction to String Theory',
  'Molecular Driving Forces',
  'YoniKahnPGREPrep',
];
$('examples').onclick = () =>
  dialog(
    'Load example',
    button(
      'Quantum Mechanics · Starter',
      () => {
        modal.close();
        replaceMap(starter);
      },
      'share-2',
    ),
    ...examples.map((name) =>
      button(
        name,
        () => {
          modal.close();
          replaceMap(() => nodeBox.load_template(name + '.json'));
        },
        'layers',
      ),
    ),
  );
function tagSelection() {
  const input = document.createElement('input');
  input.placeholder = 'Tag name';
  input.setAttribute('list', 'tagOptions');
  nodeInputMenu.refreshTagOptions();
  const add = button(
    'Add tag',
    () => {
      if (!input.value.trim()) return;
      nodeBox.addTagToSelected(input.value.trim());
      modal.close();
    },
    'plus',
  );
  input.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      add.click();
    }
  };
  dialog('Tag selected nodes', input, add);
  input.focus();
}
function findNode(connect = false) {
  const search = document.createElement('input');
  search.placeholder = 'Search titles, notes, tags or #ID';
  const list = document.createElement('div');
  list.className = 'results';
  const direction = document.createElement('select');
  direction.append(new Option('Add a prerequisite', 'low'), new Option('This node is required by…', 'high'));
  function update() {
    const query = search.value.toLowerCase().trim();
    list.replaceChildren();
    for (const { nodeData: n } of nodeBox.nodes) {
      if (connect && nodeInputMenu.current.id === n.id) continue;
      if (![`#${n.id}`, titleOf(n), n.description, ...n.tags].some((s) => s.toLowerCase().includes(query)))
        continue;
      const row = button('', () => {
        modal.close();
        if (!connect) return navigate(n.id);
        const ids = [n.id, nodeInputMenu.current.id];
        nodeBox.addEdge(...(direction.value === 'low' ? ids : ids.reverse()));
      });
      const name = document.createElement('span');
      renderMath(name, titleOf(n));
      row.append(name, '#' + n.id);
      list.append(row);
    }
    if (!list.children.length) list.textContent = 'No matching nodes';
  }
  search.oninput = update;
  search.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      list.firstElementChild?.click();
    }
  };
  dialog(connect ? 'Add connection' : 'Find node', ...(connect ? [direction] : []), search, list);
  search.focus();
  update();
}
$('search').onclick = () => findNode();
$('connect').onclick = () => findNode(true);
$('help').onclick = () => {
  const keys = document.createElement('dl');
  for (const [key, description] of [
    ['Double-click', 'Create a node'],
    ['Drag canvas', 'Pan the map'],
    ['Scroll', 'Zoom around cursor'],
    ['Drag top handle', 'Link to a node that needs this one'],
    ['Drag bottom handle', 'Link to a prerequisite'],
    ['Right-click line', 'Disconnect nodes'],
    ['Ctrl + right-drag', 'Cut crossed lines on release. Esc cancels.'],
    ['Right-click node', 'Highlight prerequisite chain. Esc clears it.'],
    ['Ctrl + Z', 'Undo map edit'],
    ['Ctrl + Shift + Z / Ctrl + Y', 'Redo map edit'],
    ['Right-click', 'More actions'],
    ['Shift + drag / right drag', 'Box select'],
    ['Shift + click', 'Toggle selection'],
    ['Ctrl + C / V', 'Copy or paste at cursor'],
    ['Delete', 'Remove selection'],
    ['Ctrl + K', 'Find node'],
    ['Ctrl + S / Ctrl + Shift + S', 'Save locally / export'],
    ['Alt', 'Hold to reverse tag visibility'],
    ['V / H / F', 'Pointer / hand / fit map'],
    ['Esc', 'Close or clear selection'],
    ['$…$ / $$…$$', 'Inline / display math'],
  ]) {
    const term = document.createElement('dt'),
      desc = document.createElement('dd');
    term.textContent = key;
    desc.textContent = description;
    keys.append(term, desc);
  }
  dialog('Help & shortcuts', keys);
};

function inView(node) {
  const [x, y] = node.getEboxPosition();
  return x > 18 && x < canvas.clientWidth - 95 && y > 24 && y < canvas.clientHeight - 58;
}
function navigate(id) {
  nodeInputMenu.populate(nodeBox.getNodeById(id).nodeData);
  nodeBox.centerOnNode(id);
}
function createNode(point) {
  if (innerWidth < 860) document.body.classList.add('collapsed');
  const center = [canvas.clientWidth / 2, canvas.clientHeight / 2];
  const [x, y] = (point || center).map((v, i) => {
    const coord = v / nodeBox.scaleFactor - nodeBox.pan[i];
    return nodeBox.snapNodes ? Math.round(coord / defaultGridSize) * defaultGridSize : coord;
  });
  let freeY = y;
  while (nodeBox.nodes.some((n) => Math.abs(n.nodeData.x - x) < 90 && Math.abs(n.nodeData.y - freeY) < 42))
    freeY += 60;
  const node = nodeBox.addNode(null, x, freeY);
  nodeBox.clearSelectedNodes();
  nodeBox.refreshStyleRules();
  nodeInputMenu.populate(node.nodeData);
  $('nameInputField').lastElementChild.click();
}
$('newNode').onclick = () => createNode();
canvas.ondblclick = (e) => {
  if (!e.target.closest('.node,#toolbar')) createNode(nodeBox.local(e));
};
canvas.addEventListener('mousemove', (e) => (lastMousePos = nodeBox.local(e)));
function bounds() {
  const xs = nodeBox.nodes.map((n) => n.nodeData.x),
    ys = nodeBox.nodes.map((n) => n.nodeData.y);
  const x = Math.min(...xs),
    y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}
function fitMap() {
  if (!nodeBox.nodes.length) return;
  const { x, y, w, h } = bounds();
  const s = (nodeBox.scaleFactor = Math.max(
    0.03,
    Math.min(1.25, (canvas.clientWidth - 65) / (w + 130), (canvas.clientHeight - 120) / (h + 40)),
  ));
  nodeBox.setPan([(canvas.clientWidth / s - w - 115) / 2 - x, ((canvas.clientHeight - 50) / s - h) / 2 - y]);
}
$('zoomOut').onclick = () => nodeBox.zoomAt(nodeBox.scaleFactor / 1.1);
$('zoomIn').onclick = () => nodeBox.zoomAt(nodeBox.scaleFactor * 1.1);
$('zoom').onclick = () => nodeBox.zoomAt(1);
$('fit').onclick = fitMap;
function tool(hand) {
  nodeBox.hand = hand;
  canvas.classList.toggle('hand', hand);
  $('pointer').setAttribute('aria-pressed', !hand);
  $('hand').setAttribute('aria-pressed', hand);
}
$('pointer').onclick = () => tool(false);
$('hand').onclick = () => tool(true);
$('toolbar').onmousedown = (e) => e.stopPropagation();

// CSS handles the UI. The canvas, favicon and saved map rules need concrete colors.
let accentHex;
const logo = document.querySelector('.brand img');
function syncTheme() {
  const swatch = document.createElement('canvas');
  swatch.width = swatch.height = 64;
  const ctx = swatch.getContext('2d');
  ctx.fillStyle = getComputedStyle($('minimap')).color;
  ctx.fillRect(0, 0, 64, 64);
  // The map format and the rule editor both require six-digit sRGB hex.
  const rgb = ctx.getImageData(0, 0, 1, 1).data.slice(0, 3);
  accentHex = '#' + Array.from(rgb, (v) => v.toString(16).padStart(2, '0')).join('');
  if (logo.naturalWidth && location.protocol !== 'file:') {
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(logo, 0, 0, 64, 64);
    document.querySelector('link[rel="icon"]').href = swatch.toDataURL();
  }
  drawOverview();
}
let overviewFrame;
function drawOverview() {
  if (overviewFrame) return;
  overviewFrame = requestAnimationFrame(() => {
    overviewFrame = null;
    const map = $('minimap');
    const ctx = map.getContext('2d');
    ctx.clearRect(0, 0, map.width, map.height);
    if (!nodeBox.nodes.length) return;
    const { x, y, w, h } = bounds();
    const s = Math.min(360 / (w + 60), 196 / (h + 60));
    const dx = (map.width - w * s) / 2 - x * s,
      dy = (map.height - h * s) / 2 - y * s;
    const pos = (n) => [dx + n.nodeData.x * s, dy + n.nodeData.y * s];
    ctx.strokeStyle = '#758595';
    ctx.lineWidth = 2;
    for (const { lid, hid } of nodeBox.edges) {
      const [a, b] = pos(nodeBox.getNodeById(lid)),
        [c, d] = pos(nodeBox.getNodeById(hid));
      ctx.beginPath();
      ctx.moveTo(a, b);
      ctx.bezierCurveTo(a, (b + d) / 2, c, (b + d) / 2, c, d);
      ctx.stroke();
    }
    for (const n of nodeBox.nodes) {
      ctx.fillStyle = nodeInputMenu.current?.id === n.id ? accentHex : '#d7dfe9';
      ctx.beginPath();
      ctx.arc(...pos(n), nodeBox.nodes.length > 100 ? 2 : 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = ctx.strokeStyle = accentHex;
    ctx.beginPath();
    ctx.roundRect(
      dx - nodeBox.pan[0] * s,
      dy - nodeBox.pan[1] * s,
      (canvas.clientWidth * s) / nodeBox.scaleFactor,
      (canvas.clientHeight * s) / nodeBox.scaleFactor,
      6,
    );
    ctx.globalAlpha = 0.08;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.stroke();
    map.onpointerdown = (e) => {
      map.setPointerCapture(e.pointerId);
      move(e);
    };
    map.onpointermove = (e) => {
      if (map.hasPointerCapture(e.pointerId)) move(e);
    };
    function move(e) {
      nodeBox.setPan([
        canvas.clientWidth / 2 / nodeBox.scaleFactor - ((e.offsetX * map.width) / map.clientWidth - dx) / s,
        canvas.clientHeight / 2 / nodeBox.scaleFactor -
          ((e.offsetY * map.height) / map.clientHeight - dy) / s,
      ]);
    }
  });
}
new ResizeObserver(drawOverview).observe(canvas);
new MutationObserver(syncTheme).observe(document.documentElement, {
  attributes: true,
  attributeFilter: ['style', 'class'],
});
if (!logo.complete) logo.addEventListener('load', syncTheme, { once: true });
syncTheme();

// Personal preferences are independent of the current map and its export.
const preferencesKey = 'conceptMap.appearance';
const defaultAccent = accentHex;
const sizeInput = $('noteSize');
const picker = $('accentPicker');
const preferences = {};
try {
  const saved = JSON.parse(localStorage.getItem(preferencesKey));
  if (/^#[0-9a-f]{6}$/i.test(saved?.accent)) preferences.accent = saved.accent;
  if (Number.isInteger(saved?.size) && saved.size >= +sizeInput.min && saved.size <= +sizeInput.max)
    preferences.size = saved.size;
  if (typeof saved?.tags === 'boolean') pinned = saved.tags;
} catch {
  // Use the stylesheet defaults if storage is unavailable or invalid.
}

function savePreferences() {
  try {
    localStorage.setItem(preferencesKey, JSON.stringify({ ...preferences, tags: pinned }));
  } catch {
    notify('Could not save preferences. Changes will last until reload.');
  }
}

function applyAppearance() {
  const color = preferences.accent || defaultAccent;
  if (picker.value !== color) picker.value = color;
  $('colorValue').textContent = picker.value.toUpperCase();
  document.documentElement.style.setProperty('--main-color', preferences.accent || '');
  for (const swatch of $('swatches').children) {
    swatch.setAttribute('aria-pressed', swatch.value === picker.value);
  }
  sizeInput.value = preferences.size || sizeInput.defaultValue;
  $('sizeValue').value = sizeInput.value + ' px';
  sizeInput.setAttribute('aria-valuetext', sizeInput.value + ' pixels');
  document.body.style.setProperty('--note-size', sizeInput.value + 'px');
}

function chooseAccent(color) {
  preferences.accent = color;
  applyAppearance();
  savePreferences();
}

const presets = {
  Blue: '#92ceff', Lavender: '#bc98ff', Rose: '#ff92bc', Coral: '#ff9a85',
  Amber: '#ffcc73', Mint: '#76efb5', Teal: '#68dedd', Silver: '#d6dce5',
};
for (const [name, color] of Object.entries(presets)) {
  const swatch = button('', () => chooseAccent(color), 'check', name);
  swatch.value = color;
  swatch.setAttribute('aria-label', name);
  swatch.style.backgroundColor = color;
  $('swatches').append(swatch);
}
picker.oninput = () => chooseAccent(picker.value);
sizeInput.oninput = () => {
  preferences.size = sizeInput.valueAsNumber;
  applyAppearance();
  savePreferences();
};
$('resetAppearance').onclick = () => {
  delete preferences.accent;
  delete preferences.size;
  applyAppearance();
  savePreferences();
};
$('settings').onclick = () => {
  $('settingsDialog').showModal();
  const sample = $('noteSample');
  if (!sample.querySelector('mjx-container')) renderMath(sample, sample.textContent);
};
$('settingsDone').onclick = () => $('settingsDialog').close();
applyAppearance();
showTags();

document.addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]')) return;
  const editing = e.target.matches('textarea,input,select');
  if (e.key === 'Escape') {
    if (editing) e.target.blur();
    else {
      dismiss();
      nodeInputMenu.handleSubmit();
      nodeBox.clearSelectedNodes();
    }
  } else if (e.ctrlKey || e.metaKey) {
    switch (e.key.toLowerCase()) {
      case 'z':
      case 'y':
        if (editing) return;
        e.preventDefault();
        mapHistory.step(e.shiftKey || e.key.toLowerCase() === 'y' ? 1 : -1);
        break;
      case 's':
        e.preventDefault();
        e.shiftKey ? nodeBox.exportNodeData() : save();
        break;
      case 'k':
        e.preventDefault();
        findNode();
        break;
      case 'c':
        if (!editing && nodeBox.selectedNodes.length) {
          localStorage.setItem(
            'copiedNodeData',
            JSON.stringify(nodeBox.selectedNodes.map((n) => n.nodeData)),
          );
          notify('Selection copied');
        }
        break;
      case 'v':
        if (!editing) nodeBox.pasteNodes(e);
        break;
    }
  } else if (!editing) {
    if (e.key === 'Alt') {
      e.preventDefault();
      holdingAlt = true;
      showTags();
    }
    if (e.key === 'Delete' && nodeBox.selectedNodes.length)
      confirmDelete(nodeBox.selectedNodes.map((n) => n.id));
    if (e.key === 'f') fitMap();
    if (e.key === 'v') tool(false);
    if (e.key === 'h') tool(true);
  }
});
window.addEventListener('blur', () => {
  holdingAlt = false;
  showTags();
});
document.addEventListener('keyup', (e) => {
  if (e.key === 'Alt') {
    holdingAlt = false;
    showTags();
  }
});

// An editable starter, separate from the six unmodified original examples.
function starter() {
  const palette = {
    Concept: '#80bdff',
    Theorem: '#b497ff',
    Definition: '#65d9bc',
    Application: '#ffbd77',
    Proposition: '#f48fac',
  };
  const rules = Object.entries(palette).map(([target, style], id) => ({
    id,
    title: target,
    hidden: false,
    styleType: 'backgroundColor',
    style,
    ruleType: 'tag',
    target,
  }));
  const topics = [
    [
      51,
      'Quantum States',
      141,
      42,
      [37],
      'Concept',
      'A pure quantum state is represented by a ray in a Hilbert space.',
    ],
    [
      52,
      'Measurement',
      396,
      48,
      [36, 53],
      'Concept',
      'An ideal projective measurement yields an eigenvalue of the observable.',
    ],
    [
      54,
      'Time Evolution',
      654,
      48,
      [55],
      'Application',
      'A time-independent Hamiltonian generates evolution by $U(t)=e^{-iHt/\\hbar}$.',
    ],
    [
      37,
      'Hilbert Space',
      90,
      144,
      [38, 60],
      'Definition',
      'A Hilbert space is a complete inner product space.',
    ],
    [36, 'Observables', 332, 165, [39], 'Concept', 'Observables correspond to self-adjoint operators.'],
    [
      53,
      'Spectral Theorem',
      507,
      142,
      [47, 39],
      'Theorem',
      'A Hermitian matrix has an orthonormal basis of eigenvectors.',
    ],
    [
      55,
      'Schrödinger Equation',
      682,
      172,
      [56],
      'Application',
      '$$i\\hbar\\frac{\\partial}{\\partial t}|\\psi\\rangle=H|\\psi\\rangle$$',
    ],
    [
      38,
      'Inner Product',
      26,
      267,
      [40],
      'Definition',
      'The inner product $\\langle u|v\\rangle$ is conjugate linear in the first argument and linear in the second.',
    ],
    [
      60,
      'Completeness',
      188,
      267,
      [61],
      'Proposition',
      'Every Cauchy sequence in a complete space converges in that space.',
    ],
    [47, 'Eigenvalues', 507, 254, [46, 39], 'Theorem', 'The eigenvalues of a Hermitian operator are real.'],
    [
      56,
      'Hamiltonian',
      682,
      288,
      [39],
      'Concept',
      'The Hamiltonian represents the total energy of a system.',
    ],
    [
      40,
      'Bra–Ket Notation',
      28,
      385,
      [62],
      'Definition',
      'A ket $|\\psi\\rangle$ denotes a vector. Its dual is a bra $\\langle\\psi|$.',
    ],
    [
      39,
      'Hermitian Operators',
      355,
      371,
      [41, 43],
      'Concept',
      `An operator $\\hat{A}$ is Hermitian if it is equal to its own adjoint:
$$\\hat{A}=\\hat{A}^{\\dagger}$$
Equivalently, for any two states $|\\psi\\rangle$ and $|\\phi\\rangle$ in a finite-dimensional Hilbert space,
$$\\langle\\psi|\\hat{A}\\phi\\rangle=\\langle\\hat{A}\\psi|\\phi\\rangle$$
Key properties

1. All eigenvalues are real.
2. Eigenvectors with distinct eigenvalues are orthogonal.`,
    ],
    [
      46,
      'Eigenvectors',
      630,
      403,
      [44],
      'Concept',
      'For a nonzero eigenvector $v$, the relation $Av=\\lambda v$ holds.',
    ],
    [61, 'Normed Spaces', 170, 427, [62], 'Definition', 'A norm assigns a length to every vector.'],
    [
      41,
      'Adjoint Operators',
      298,
      509,
      [63, 43],
      'Definition',
      'The adjoint satisfies $\\langle u|Av\\rangle=\\langle A^\\dagger u|v\\rangle$.',
    ],
    [
      43,
      'Linear Operators',
      534,
      573,
      [64, 62],
      'Concept',
      'A linear operator respects addition and scalar multiplication.',
    ],
    [
      44,
      'Matrix Properties',
      679,
      522,
      [64],
      'Proposition',
      'For compatible matrices, $(AB)^\\dagger=B^\\dagger A^\\dagger$.',
    ],
    [
      62,
      'Vector Spaces',
      94,
      644,
      [65],
      'Concept',
      'A complex vector space supports vector addition and multiplication by complex scalars.',
    ],
    [63, 'Complex Conjugate', 298, 650, [65], 'Definition', 'If $z=a+bi$, then $\\bar z=a-bi$.'],
    [
      64,
      'Matrix Algebra',
      625,
      661,
      [66],
      'Application',
      'Matrix multiplication represents the composition of linear maps.',
    ],
    [65, 'Complex Numbers', 182, 744, [], 'Concept', 'The imaginary unit satisfies $i^2=-1$.'],
    [66, 'Linear Algebra', 490, 744, [], 'Concept', 'Linear algebra studies vector spaces and linear maps.'],
  ];
  const active = innerWidth >= 1050;
  $('nodeMenu').style.display = active ? 'flex' : 'none';
  const w = Math.max(620, canvas.clientWidth),
    h = Math.max(510, canvas.clientHeight - 74);

  const allNodeData = topics.map(([id, name, x, y, connections, tag, description]) => ({
    id,
    name,
    description,
    tags: [tag],
    connections,
    x: (x * (w - 135)) / 720,
    y: (y * h) / 790,
    width: 60,
    height: 60,
  }));
  nodeBox.loadAllData(
    JSON.stringify({
      settings: { mapName: 'Quantum Mechanics', gridSnap: false, scaleFactor: 1, pan: [12, 8], rules },
      allNodeData,
    }),
  );
  if (active) nodeInputMenu.populate(nodeBox.getNodeById(39).nodeData);
  if (canvas.clientWidth < 620) fitMap();
}

let worker;
function stopPython() {
  worker?.terminate();
  worker = null;
  $('run').lastChild.textContent = 'Run';
}
$('source').oninput = () => {
  nodeInputMenu.current.python = $('source').value;
  mapHistory.textInput();
};
$('codeToggle').onclick = () => {
  const panel = $('codeToggle').nextElementSibling;
  panel.hidden = !panel.hidden;
  if (!panel.hidden) $('source').focus();
};
$('run').onclick = () => {
  if (worker) {
    stopPython();
    $('output').textContent = 'Stopped';
    return;
  }
  $('plot').hidden = true;
  $('output').textContent = 'Loading Python…';
  worker = new Worker('python-worker.js');
  $('run').lastChild.textContent = 'Stop';
  worker.onmessage = ({ data }) => {
    $('output').textContent = data.text;
    if (data.plot) {
      $('plot').src = 'data:image/png;base64,' + data.plot;
      $('plot').hidden = false;
    }
    if (data.done) stopPython();
  };
  worker.onerror = () => {
    stopPython();
    $('output').textContent = 'Could not load Python. Check your connection.';
  };
  worker.postMessage($('source').value);
};

async function initPage() {
  document.body.classList.toggle('collapsed', innerWidth < 860);
  const url = new URL(location.href);
  const sheet = url.searchParams.get('sheet');
  try {
    const session = localStorage.getItem('sessionData');
    if (session) {
      nodeBox.loadAllData(session);
      if (!nodeBox.nodes.some(inView)) fitMap();
    } else starter();
    mapHistory.reset(!!session);
    ready = true;
    if (sheet && examples.includes(sheet)) {
      const load = () => nodeBox.load_template(sheet + '.json');
      if (session) replaceMap(load);
      else await load();
      url.searchParams.delete('sheet');
      history.replaceState({}, '', url);
    }
  } catch (error) {
    console.warn(error);
    if (!ready) {
      nodeBox.loadAllData(emptyConfig);
      mapHistory.reset();
    }
    ready = true;
    notify('Could not restore the map. Try importing a JSON backup.');
  }
}

// Touch uses the same graph coordinates as mouse input. A second finger
// switches to zoom without dropping a partially moved node.
const fingers = new Map();
let gesture;
function touchPair() {
  const [[a, b], [c, d]] = [...fingers.values()];
  return { center: [(a + c) / 2, (b + d) / 2], distance: Math.max(1, Math.hypot(c - a, d - b)) };
}
canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'touch' || e.target.closest('#toolbar')) return;
  e.preventDefault();
  canvas.setPointerCapture(e.pointerId);
  fingers.set(e.pointerId, nodeBox.local(e));
  if (fingers.size === 2) {
    if (gesture?.node && gesture.moved) changed();
    gesture = { ...touchPair(), scale: nodeBox.scaleFactor, pan: [...nodeBox.pan] };
  } else if (fingers.size === 1) {
    const el = e.target.closest('.node');
    const node = el && !nodeBox.hand ? nodeBox.getNodeById(el.id.split('_')[1]) : null;
    gesture = {
      node,
      start: nodeBox.local(e),
      pan: [...nodeBox.pan],
      x: node?.nodeData.x,
      y: node?.nodeData.y,
    };
  }
});
canvas.addEventListener('pointermove', (e) => {
  if (!fingers.has(e.pointerId) || !gesture) return;
  const point = nodeBox.local(e);
  fingers.set(e.pointerId, point);
  if (gesture.distance) {
    if (fingers.size !== 2) return;
    const { center, distance } = touchPair();
    nodeBox.scaleFactor = Math.max(0.03, Math.min(4, (gesture.scale * distance) / gesture.distance));
    nodeBox.setPan(
      gesture.pan.map((v, i) => v + center[i] / nodeBox.scaleFactor - gesture.center[i] / gesture.scale),
    );
    return;
  }
  const diff = point.map((v, i) => v - gesture.start[i]);
  if (!gesture.moved && Math.hypot(...diff) < 5) return;
  gesture.moved = true;
  if (!gesture.node) {
    nodeBox.setPan(gesture.pan.map((v, i) => v + diff[i] / nodeBox.scaleFactor));
  } else {
    const coords = [gesture.x, gesture.y].map((v, i) => v + diff[i] / nodeBox.scaleFactor);
    gesture.node.setPosition(
      ...coords.map((v) => (nodeBox.snapNodes ? Math.round(v / defaultGridSize) * defaultGridSize : v)),
    );
    drawOverview();
    scheduleSave();
  }
});
function endTouch(e) {
  if (!fingers.delete(e.pointerId)) return;
  if (gesture?.node && gesture.moved) {
    nodeBox.spaceLabels();
    changed();
  }
  if (gesture && !gesture.distance && !gesture.moved && e.type === 'pointerup') {
    // Wait for the browser's synthetic click before opening a panel under the finger.
    const node = gesture.node;
    setTimeout(() => {
      if (node) nodeInputMenu.populate(node.nodeData);
      else nodeInputMenu.handleSubmit();
    }, 55);
  }
  gesture = null;
}
canvas.addEventListener('pointerup', endTouch);
canvas.addEventListener('pointercancel', endTouch);
initPage();
