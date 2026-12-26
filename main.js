// Screen coordinates are relative to the canvas, not the document.
const svgNS = "http://www.w3.org/2000/svg";
const defaultGridSize = 30;
const defaultNodeSize = 60; // retain width and height for legacy exports
const $ = id => document.getElementById(id);
const titleOf = data => data.name || `Node ${data.id}`;

function renderMath(element, text) {
  MathJax.typesetClear?.([element]);
  // Display equations already create their own line breaks.
  element.textContent = text.replace(/\n?(\$\$[\s\S]*?\$\$)\n?/g, '$1');
  if (text.match(/[$\\]/)) {
    MathJax.startup.promise.then(() => MathJax.typesetPromise([element])).catch(console.warn);
  }
}
const emptyConfig = JSON.stringify({
  'allNodeData': [],
  'settings': {
    'gridSnap': true,
    'mapName': '',
    'pan': [0, 0],
    'rules': [],
    'scaleFactor': 1,
  }
});

class rightClickMenu {
  constructor(element) {
    this.element = element;
    this.x = 0;
    this.y = 0;
    this.targetNodeId = null;
    this.onNodeOnly = ["deleteNode", "highlightNode"];
    this.rcButtons = {
      'newNode': document.getElementById("newNodeRCButton"),
      'deleteNode': document.getElementById("deleteNodeRCButton"),
      'highlightNode': document.getElementById("highlightNodeRCButton"),
      'deleteSelected': document.getElementById("deleteSelectedRCButton"),
      'findNode': document.getElementById("findNodeRCButton"),
      'addTags': document.getElementById("addTagRCButton")
    }
    this.rcButtons.newNode.onclick = () => createNode([this.x, this.y]);
    this.rcButtons.deleteNode.onclick = () => confirmDelete([this.targetNodeId]);
    this.rcButtons.highlightNode.onclick = () => nodeBox.selectPrerequisites(this.targetNodeId);
    this.rcButtons.deleteSelected.onclick = () => confirmDelete(nodeBox.selectedNodes.map(n => n.id));
    this.rcButtons.findNode.onclick = () => findNode();
    this.rcButtons.addTags.onclick = () => tagSelection();
  }
  setControlVisibility(target = null) {
    Object.entries(this.rcButtons).forEach(([key, element]) => {
      element.style.display = ((target == 'node' && this.onNodeOnly.includes(key)) || (target != 'node' && !this.onNodeOnly.includes(key))) ? 'block' : 'none';
    })
    this.rcButtons['deleteSelected'].style.display = (nodeBox.selectedNodes.length > 0) ? 'block' : 'none';
    this.rcButtons['addTags'].style.display = (nodeBox.selectedNodes.length > 0) ? 'block' : 'none';
    this.rcButtons['findNode'].style.display = (nodeBox.nodes.length > 0) ? 'block' : 'none';
  }
  open(e) {
    this.setControlVisibility(this.targetNodeId == null ? null : "node");
    showPopup(this.element, e.clientX, e.clientY);
    [this.x, this.y] = nodeBox.local(e);
  }
  openOnNode(e, NodeId) {
    e.preventDefault();
    e.stopPropagation();
    this.targetNodeId = NodeId;
    this.open(e);
  }
  close() {
    this.element.style.display = 'none';
    this.targetNodeId = null;
  }
}

class Edge {
  constructor(p1, p2) {
    this.path = document.createElementNS(svgNS, "path");
    this.path.classList.add("edge");
    this.path.addEventListener("contextmenu", e => {
      e.preventDefault();
      e.stopPropagation();
      nodeBox.removeEdgeByPath(this);
    });
    this.path.addEventListener("mousedown", e => {
      if (e.button === 2) e.stopPropagation();
    });
    this.rebuildCurve(p1, p2);
  }
  rebuildCurve([x, y], [u, v]) {
    // The prerequisite always leaves through the top, even for inverted links.
    const bend = Math.max(22, Math.abs(y - v) * .73);
    this.path.setAttribute("d", `M${x},${y} C${x},${y-bend} ${u},${v+bend} ${u},${v}`);
  }
}

class Node {
  constructor(x, y, id) {
    this.id = id;
    this.nodeData = {
      'id': this.id,
      'name': '',
      'description': '',
      'tags': [],
      'connections': [],
      'x': 0,
      'y': 0,
      'width': defaultNodeSize,
      'height': defaultNodeSize
    }
    this.element = document.createElement('div');
    this.element.classList.add("node");
    this.element.id = `nodeElement_${this.id}`
    this.nameDisplay = document.createElement("p")
    this.nameDisplay.classList.add("nodeName")
    this.nameDisplay.textContent = `Node ${this.id}`
    this.labels = document.createElement('div');
    this.labels.className = 'labels';
    this.chips = document.createElement('div');
    this.chips.className = 'chips';
    this.labels.append(this.nameDisplay, this.chips);
    this.element.append(this.labels);
    this.element.tabIndex = 0;
    this.element.setAttribute('role', 'button');
    this.element.onkeydown = e => {
      if (e.key === 'Enter') nodeInputMenu.populate(this.nodeData);
    };
    this.element.addEventListener("mousedown", this.handleClick, false);
    nodeBox.element.appendChild(this.element);
    this.element.addEventListener("contextmenu", (e) => { rcMenu.openOnNode(e, this.id) })
    this.setPosition(x, y, false)
    this.createEboxes();
  }
  createEboxes() {
    this.TopEbox = document.createElement("div");
    this.BotEbox = document.createElement("div");
    this.TopEbox.classList.add("nodeEbox");
    this.BotEbox.classList.add("nodeEbox");
    this.TopEbox.addEventListener("mousedown", (e) => { e.stopPropagation(); e.preventDefault(); this.handleEboxClick(e, "top") })
    this.BotEbox.addEventListener("mousedown", (e) => { e.stopPropagation(); e.preventDefault(); this.handleEboxClick(e, "bot") })
    this.TopEbox.title = 'Drag to a node that requires this concept';
    this.BotEbox.title = 'Drag to a prerequisite';
    this.element.append(this.TopEbox, this.BotEbox);
    this.element.addEventListener("mouseup", e => this.checkNewEdge(e));
  }
  handleClick = e => {
    if (nodeBox.hand) return;
    if (e.button === 0 && document.activeElement.matches('input,textarea')) document.activeElement.blur();
    if (e.button === 0) {
      if (e.shiftKey || e.ctrlKey || e.metaKey) {
        this.element.classList.toggle('selectedNode');
        nodeBox.selectedNodes = nodeBox.nodes.filter(n => n.element.classList.contains('selectedNode'));
      } else {
        const group = nodeBox.selectedNodes.includes(this);
        if (!group) nodeBox.clearSelectedNodes();
        const origins = (group ? nodeBox.selectedNodes : [this]).map(n => [n, n.nodeData.x, n.nodeData.y]);
        let moved = false;
        const move = event => {
          const dx = event.clientX - e.clientX, dy = event.clientY - e.clientY;
          if (!moved && Math.hypot(dx, dy) < 4) return;
          moved = true;
          const delta = (d,base) => nodeBox.snapNodes
            ? Math.round((base + d/nodeBox.scaleFactor)/defaultGridSize)*defaultGridSize - base
            : d/nodeBox.scaleFactor;
          const shiftX = delta(dx,origins[0][1]), shiftY = delta(dy,origins[0][2]);
          for (const [n,x,y] of origins) n.setPosition(x + shiftX, y + shiftY);
          drawOverview();
        };
        document.addEventListener('mousemove', move);
        document.addEventListener('mouseup', () => {
          document.removeEventListener('mousemove', move);
          if (!moved) nodeInputMenu.populate(this.nodeData);
          else { nodeBox.spaceLabels(); changed(); }
        }, {once:true});
      }
    }
    e.preventDefault();
    e.stopPropagation();
  }
  setPosition(x, y, updateEdges = true) {
    this.nodeData.x = x;
    this.nodeData.y = y;
    const [left, top] = this.getEboxPosition();
    this.element.style.left = `${left}px`;
    this.element.style.top = `${top}px`;
    if (updateEdges) nodeBox.checkNodeEdges(this.id);
  }
  handleEboxClick(e, type) {
    if (e.button !== 0) return;
    nodeBox.originEbox = {type, NodeId:this.id};
    nodeBox.element.classList.add('connecting');
    this.tempEdge = new Edge(this.getEboxPosition(), this.getEboxPosition());
    this.tempEdge.path.classList.add('draft');
    nodeBox.edgeBox.appendChild(this.tempEdge.path);
    const move = event => {
      const points = [this.getEboxPosition(), nodeBox.local(event)];
      this.tempEdge.rebuildCurve(...(type === 'top' ? points : points.reverse()));
    };
    document.addEventListener("mousemove", move);
    document.addEventListener("wheel", move);
    document.addEventListener("mouseup", () => {
      document.removeEventListener("mousemove", move);
      document.removeEventListener("wheel", move);
      nodeBox.element.classList.remove('connecting');
      this.tempEdge.path.remove();
    }, {once:true});
  }
  checkNewEdge(e) {
    const from = nodeBox.originEbox;
    if (!from || (e.target.classList.contains('nodeEbox') &&
        (e.target === this.TopEbox) === (from.type === 'top'))) return;
    if (from.type === "top") nodeBox.addEdge(from.NodeId, this.id);
    else nodeBox.addEdge(this.id, from.NodeId);
  }
  getEboxPosition() {
    return [this.nodeData.x, this.nodeData.y].map((v,i) => (v + nodeBox.pan[i]) * nodeBox.scaleFactor);
  }
  setNodeData(nodeData) {
    Object.assign(this.nodeData, nodeData);
    renderMath(this.nameDisplay, titleOf(this.nodeData));
    this.element.setAttribute('aria-label', titleOf(this.nodeData));
  }
  removeConnection(nid) {
    this.nodeData.connections = this.nodeData.connections.filter((connection) => connection != nid);
  }
}

class NodeBox {
  constructor() {
    this.element = document.getElementById("nodeBox");
    this.edgeBox = document.getElementById("edgeBox");
    this.gridElement = document.getElementById("gridElement");
    this.nodes = [];
    this.byId = new Map();
    this.edges = [];
    this.panOrigin = [];
    this.element.addEventListener("mousedown", this.handleClick);
    this.originEbox = null;
    this.scaleFactor = 1;
    this.pan = [0, 0];
    this.selectionBox = document.getElementById("selectionBox");
    this.selectedNodes = [];
    this.mapNameInput = document.getElementById("mapNameInput")
    this.snapNodes = true;
    this.rules = [];
    this.element.addEventListener("wheel", this.handleZoom, {passive:false})
    this.element.addEventListener("contextmenu", e => e.preventDefault())
    document.addEventListener("mouseup", () => { this.originEbox = null })
  }
  local(e) {
    const rect = this.element.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  }
  handleClick = e => {
    if (e.target.closest('#toolbar')) return;
    if (e.button === 2 || (e.button === 0 && e.shiftKey)) {
      this.selectionOrigin = [e.clientX, e.clientY];
      this.selectionBox.style.width = '0px';
      this.selectionBox.style.height = '0px';
      document.addEventListener("mousemove", this.handleRightDrag);
      document.addEventListener("mouseup", this.handleSelection, { once: true });
    } else if (e.button === 0 || e.button === 1) {
      this.panOrigin = [e.clientX, e.clientY];
      document.addEventListener("mousemove", this.handleLeftDrag);
      document.addEventListener("mouseup", event => {
        document.removeEventListener("mousemove", this.handleLeftDrag);
        if (Math.hypot(event.clientX-e.clientX,event.clientY-e.clientY) < 3 && !this.hand) {
          nodeInputMenu.handleSubmit();
          this.clearSelectedNodes();
        }
      }, {once:true});
    }
  }
  handleRightDrag = e => {
    this.selectionBox.style.display = 'block';
    this.selectionBox.style.width = `${Math.abs(e.clientX - this.selectionOrigin[0])}px`;
    this.selectionBox.style.height = `${Math.abs(e.clientY - this.selectionOrigin[1])}px`;
    this.selectionBox.style.top = this.selectionOrigin[1] > e.clientY ? `${e.clientY}px` : `${this.selectionOrigin[1]}px`;
    this.selectionBox.style.left = this.selectionOrigin[0] > e.clientX ? `${e.clientX}px` : `${this.selectionOrigin[0]}px`;
  }
  handleSelection = e => {
    if (Math.hypot(e.clientX-this.selectionOrigin[0],e.clientY-this.selectionOrigin[1]) < 3) {
      if (e.button === 2) rcMenu.open(e);
    }
    else {
      //get all nodes in box;
      if (!e.ctrlKey) {
        this.clearSelectedNodes()
      };
      const xmin = Math.min(e.clientX, this.selectionOrigin[0]);
      const xmax = Math.max(e.clientX, this.selectionOrigin[0]);
      const ymin = Math.min(e.clientY, this.selectionOrigin[1]);
      const ymax = Math.max(e.clientY, this.selectionOrigin[1]);
      this.nodes.forEach((node) => {
        const {left,top} = this.element.getBoundingClientRect();
        const [x,y] = node.getEboxPosition();
        if (x+left >= xmin && x+left <= xmax && y+top >= ymin && y+top <= ymax) {
          this.selectedNodes.push(node);
        }
      }
      );
      this.selectNodes([...new Set(this.selectedNodes)]);
    }

    this.selectionBox.style.display = 'none';
    document.removeEventListener("mousemove", this.handleRightDrag);
  }
  selectPrerequisites(id) {
    if (nodeInputMenu.current && nodeInputMenu.current.id !== id) nodeInputMenu.handleSubmit();
    this.selectNodes(this.getAllPreconnects(this.getNodeById(id)));
  }
  selectNodes(nodes) {
    this.clearSelectedNodes();
    this.selectedNodes = nodes;
    nodes.forEach(node => node.element.classList.add('selectedNode'));
  }
  clearSelectedNodes = e => {
    this.selectedNodes.forEach((node) => {
      node.element.classList.remove("selectedNode");
    })
    this.selectedNodes = [];
  }
  setPan(newPan) {
    this.pan = newPan;
    const scale = this.scaleFactor;
    const step = defaultGridSize * scale * (scale < .4 ? 4 : 1);
    this.gridElement.style.backgroundPosition = newPan.map(v => v*scale+'px').join(' ');
    this.gridElement.style.backgroundSize = `${step}px ${step}px`;
    this.element.style.setProperty('--zoom', scale);
    $('zoom').textContent = Math.round(scale*100)+'%';
    this.refreshAllNodes();
    drawOverview();
    scheduleSave();
  }
  zoomAt(scale, point = [this.element.clientWidth/2, this.element.clientHeight/2]) {
    const oldSF = this.scaleFactor;
    this.scaleFactor = Math.min(4,Math.max(.03,scale));
    this.setPan(this.pan.map((v,i) => v + point[i]*(1/this.scaleFactor-1/oldSF)));
  }
  handleZoom = e => {
    e.preventDefault();
    this.zoomAt(this.scaleFactor * (e.deltaY < 0 ? 1.1 : 1/1.1), this.local(e));
  }
  addTagToSelected(tagText) {
    this.selectedNodes.forEach((node) => {
      if (!node.nodeData.tags.includes(tagText)) {
        let newNodeData = node.nodeData;
        newNodeData.tags.push(tagText);
        node.setNodeData(newNodeData);
      }
    })
    this.refreshStyleRules();
  }
  handleLeftDrag = e => {
    this.setPan([(e.clientX - this.panOrigin[0]) / this.scaleFactor + this.pan[0], (e.clientY - this.panOrigin[1]) / this.scaleFactor + this.pan[1]]);
    this.panOrigin = [e.clientX, e.clientY];
  }
  removeNodes(ids) {
    const removed = new Set(ids);
    if (removed.has(nodeInputMenu.current?.id)) nodeInputMenu.handleSubmit();
    this.rules = this.rules.filter(rule => rule.ruleType !== 'preconnect' || !removed.has(Number(rule.target)));
    for (const {lid,hid,edge} of this.edges) {
      if (removed.has(lid) || removed.has(hid)) edge.path.remove();
    }
    this.edges = this.edges.filter(({lid,hid}) => !removed.has(lid) && !removed.has(hid));
    for (const node of this.nodes) {
      if (removed.has(node.id)) {
        MathJax.typesetClear?.([node.element]);
        node.element.remove();
        this.byId.delete(node.id);
      } else {
        node.nodeData.connections = node.nodeData.connections.filter(id => !removed.has(id));
      }
    }
    this.nodes = this.nodes.filter(node => !removed.has(node.id));
    this.selectedNodes = this.selectedNodes.filter(node => !removed.has(node.id));
    this.refreshStyleRules();
  }
  addNode(e, x, y, id = null) {
    var newNodeId = id;
    if (id == null) { newNodeId = this.nodes.length == 0 ? 0 : 1 + Math.max(...this.nodes.map((node) => node.id)) };
    const newNode = new Node(x, y, newNodeId);
    this.nodes.push(newNode);
    this.byId.set(newNodeId,newNode);
    return newNode;
  }
  getNodeById = (nid) => this.byId.get(Number(nid));
  getNodeByName = (name) => this.nodes.find(node => titleOf(node.nodeData) === name);
  addEdge(lid, hid, addEdgeToNode = true) {
    if (addEdgeToNode && this.getAllPreconnects(this.getNodeById(lid)).some(n => n.id === hid)) {
      notify("That connection would create a cycle.");
      return;
    }
    if (!addEdgeToNode || !(nodeBox.getNodeById(hid).nodeData.connections.includes(lid)) && lid != hid) {
      const p1 = this.getNodeById(lid).getEboxPosition("top");
      const p2 = this.getNodeById(hid).getEboxPosition('bot');
      const newEdge = new Edge(p1, p2);
      nodeBox.edgeBox.appendChild(newEdge.path);
      this.edges.push({ lid: lid, hid: hid, edge: newEdge });
      if (addEdgeToNode) { this.getNodeById(hid).nodeData.connections.push(lid); nodeBox.refreshStyleRules() };
    }
  }
  checkNodeEdges(nid) {
    this.edges.filter((edge) => (edge.lid == nid || edge.hid == nid)).forEach((edge) => this.refreshEdge(edge))
  }
  refreshEdge(edge) {
    const p1 = this.getNodeById(edge.lid).getEboxPosition('top');
    const p2 = this.getNodeById(edge.hid).getEboxPosition('bot');
    edge.edge.rebuildCurve(p1, p2);
  }
  centerOnNode(nodeID) {
    const node = this.getNodeById(nodeID);
    this.selectNodes([node]);
    const scale = this.scaleFactor = Math.max(this.scaleFactor,.85);
    this.setPan([this.element.clientWidth/scale/2-node.nodeData.x, this.element.clientHeight/scale/2-node.nodeData.y]);
  }
  refreshAllNodes() {
    this.nodes.forEach(node => node.setPosition(node.nodeData.x, node.nodeData.y, false));
    this.refreshAllEdges();
  }
  refreshAllEdges() {
    this.edges.forEach((edge) => this.refreshEdge(edge));
  }
  removeAllNodes() {
    this.clearSelectedNodes();
    MathJax.typesetClear?.([this.element]);
    this.nodes.forEach(node => {
      node.element.remove();
    });
    this.edgeBox.replaceChildren();
    this.nodes = [];
    this.byId = new Map();
    this.edges = [];
  }
  removeEdgeByPath(path) {
    this.removeEdges(new Set([path]));
  }
  removeEdges(paths) {
    this.edges = this.edges.filter(({edge, lid, hid}) => {
      if (!paths.has(edge)) return true;
      this.getNodeById(hid).removeConnection(lid);
      edge.path.remove();
      return false;
    });
    this.refreshStyleRules();
  }
  serialize(includeView = true) {
    const saveData = {
      'settings': {
        'mapName': this.mapNameInput.value,
        ...(includeView ? {scaleFactor: this.scaleFactor, pan: this.pan} : {}),
        'gridSnap': this.snapNodes,
        'rules': this.rules,
      },
      'allNodeData': this.nodes.map((node) => node.nodeData)
    };
    return JSON.stringify(saveData);
  }
  saveNodeData() {
    try {
      localStorage.setItem('sessionData', this.serialize());
      $('save').querySelector('span').textContent = 'Saved locally';
    } catch {
      $('save').querySelector('span').textContent = 'Save failed';
      notify('Browser storage unavailable. Export a copy to keep your changes.');
    }
  }
  loadAllData(sessionData, mode = 'replace') {
    const newSessionData = JSON.parse(sessionData);
    if (!this.validateSessionData(newSessionData)) throw Error('Invalid map');
    nodeInputMenu.handleSubmit();
    if (mode !== 'restore') filters.clear();
    this.scaleFactor = newSessionData.settings.scaleFactor;
    this.pan = newSessionData.settings.pan;
    this.mapNameInput.value = newSessionData.settings.mapName;
    this.snapNodes = newSessionData.settings.gridSnap;
    $('gridSnapButton').setAttribute('aria-pressed', this.snapNodes);
    this.removeAllNodes();
    newSessionData.allNodeData.forEach((nodeData) => {
      const newNode = this.addNode(null, nodeData.x, nodeData.y, nodeData.id);
      newNode.setNodeData(nodeData);
    });
    this.nodes.forEach((node) => {
      node.nodeData.connections.forEach((lid) => {
        this.addEdge(lid, node.id, false);
      })
    });
    this.rules = (newSessionData.settings.rules != null) ? newSessionData.settings.rules : [];
    this.refreshStyleRules(false);
    this.setPan(this.pan);
    if (ready && mode === 'replace') mapHistory.reset();
    if (mode === 'clear') changed();
  }
  async load_template(filename) {
    const response = await fetch('Examples/' + encodeURIComponent(filename));
    if (!response.ok) throw Error('Example unavailable');
    this.loadAllData(await response.text());
    fitMap();
  }
  // Let labels wrap earlier on maps originally laid out for small rectangular cards.
  spaceLabels() {
    const ordered = this.nodes.map(n => n.nodeData).sort((a,b) => a.x-b.x);
    ordered.forEach(({id,x,y},i) => {
      let width = 145;
      for (let j=i+1; j<ordered.length && ordered[j].x-x<170; j++) {
        if (Math.abs(ordered[j].y-y) < 35) {
          width = Math.max(50,ordered[j].x-x-30);
          break;
        }
      }
      this.getNodeById(id).labels.style.setProperty('--space',width+'px');
    });
  }
  refreshStyleRules(record = true) {
    this.spaceLabels();
    this.nodes.forEach(node => {
      node.chips.replaceChildren(...node.nodeData.tags.map(tag => chip(tag)));
      node.element.style.removeProperty('--mark');
      node.element.style.removeProperty('--ring');
    });
    this.rules.slice().reverse().forEach(rule => { if (!rule.hidden) this.processRule(rule) });
    refreshFilters();
    nodeInputMenu.refreshLinks();
    drawOverview();
    if (record) changed();
  }
  exportNodeData = e => {
    const now = new Date();
    const jsonData = this.serialize();
    const blob = new Blob([jsonData], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${this.mapNameInput.value || 'Concept Map'}_${now.toISOString().slice(0,16).replace(':','-')}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
  validateSessionData({settings:s, allNodeData:nodes}) {
    if (!s || !Array.isArray(nodes) || !nodes.every(n => n && Number.isSafeInteger(n.id))) return false;
    const ids = new Set(nodes.map(n => n.id));
    return ids.size === nodes.length && typeof s.mapName === 'string' &&
      typeof s.gridSnap === 'boolean' && Number.isFinite(s.scaleFactor) && s.scaleFactor > 0 &&
      Array.isArray(s.pan) && s.pan.length === 2 && s.pan.every(Number.isFinite) &&
      Array.isArray(s.rules ?? []) && (s.rules ?? []).every(r =>
        r && Number.isSafeInteger(r.id) && typeof r.title === 'string' && /^#[a-f0-9]{6}$/i.test(r.style) &&
        ['backgroundColor','border','text'].includes(r.styleType) &&
        (r.ruleType === 'preconnect' ? ids.has(Number(r.target)) : r.ruleType === 'tag' && typeof r.target === 'string')) &&
      nodes.every(n => Number.isFinite(n.x) && Number.isFinite(n.y) &&
        typeof n.name === 'string' && typeof n.description === 'string' &&
        (n.python == null || typeof n.python === 'string') &&
        Array.isArray(n.tags) && n.tags.every(t => typeof t === 'string') &&
        Array.isArray(n.connections) && n.connections.every(id => ids.has(id)));
  }
  loadFromFile = e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (file) replaceMap(async () => {
      this.loadAllData(await file.text());
      // Preserve the saved camera when it still shows at least one node.
      if (!this.nodes.some(n => inView(n))) fitMap();
    });
  }
  setNodeStyle(node, styleType, style, tag) {
    if (tag == null) {
      node.element.style.setProperty(styleType === 'border' ? '--ring' : '--mark', style);
    }
    for (const label of node.chips.children) {
      if (tag == null || label.textContent === tag) styleChip(label, styleType, style);
    }
  }
  getAllTags() {
    return [...new Set([].concat(...this.nodes.map((node) => node.nodeData.tags)))]
  }
  getAllPreconnects(targetNode) {
    const seen = new Set(), stack = [targetNode];
    while (stack.length) {
      const node = stack.pop();
      if (!node || seen.has(node)) continue;
      seen.add(node);
      node.nodeData.connections.forEach(id => stack.push(this.getNodeById(id)));
    }
    return [...seen];
  }
  getRuleDataByID(ruleID) {
    var ruleData = null;
    this.rules.forEach((_ruleData) => {
      if (_ruleData.id == ruleID) { ruleData = _ruleData }
    })
    return ruleData
  }
  setRuleData(ruleData) {
    if (ruleData.id != null) {
      for (let i = 0; i < nodeBox.rules.length; i++) {
        if (nodeBox.rules[i].id == ruleData.id) {
          nodeBox.rules[i] = ruleData;
        }
      }
    }
    else {
      ruleData.id = this.rules.length > 0 ? Math.max(...this.rules.map((rule) => rule.id)) + 1 : 0;
      this.rules.push(ruleData);
    }
    this.refreshStyleRules();
  }
  processRule(rule) {
    switch (rule.ruleType) {
      case "preconnect":
        this.getAllPreconnects(this.getNodeById(rule.target)).forEach((preconnect) => {
          this.setNodeStyle(preconnect, rule.styleType, rule.style);
        });
        break;
      case "tag":
        this.nodes.forEach((node) => { if (node.nodeData.tags.includes(rule.target)) { this.setNodeStyle(node, rule.styleType, rule.style, rule.target) } });
        break;
    }
  }
  pasteNodes(e) {
    const copiedNodeData = JSON.parse(localStorage.getItem("copiedNodeData"));
    if (!copiedNodeData?.length) return;
    let nodeIdMapping = Object.fromEntries(copiedNodeData.map((nodeData) => [nodeData.id, 0]));
    let nodeShift = [copiedNodeData[0].x, copiedNodeData[0].y];
    copiedNodeData.slice(1).forEach((nodeData) => {
      if (nodeData.x <= nodeShift[0] && nodeData.y <= nodeShift[1]) {
        nodeShift = [nodeData.x, nodeData.y];
      }
    })
    let newNodes = copiedNodeData.map(() => nodeBox.addNode(e, 0, 0));
    for (let i = 0; i < newNodes.length; i++) {
      //override new node id to avoid overlap
      nodeIdMapping[copiedNodeData[i].id] = newNodes[i].id;
      copiedNodeData[i].id = newNodes[i].id;
      copiedNodeData[i].x = copiedNodeData[i].x + lastMousePos[0] / nodeBox.scaleFactor - nodeShift[0] - nodeBox.pan[0];
      copiedNodeData[i].y = copiedNodeData[i].y + lastMousePos[1] / nodeBox.scaleFactor - nodeShift[1] - nodeBox.pan[1];
      // Check if name is taken (pasting to same map) and reset name if so
      if (nodeBox.nodes.map((node) => node.nodeData.name).includes(copiedNodeData[i].name)) {
        copiedNodeData[i].name = '';
      }
    }
    //Handle Connections
    for (let i = 0; i < copiedNodeData.length; i++) {
      copiedNodeData[i].connections = copiedNodeData[i].connections.filter((connectionId) => Object.keys(nodeIdMapping).includes(connectionId.toString()));
      copiedNodeData[i].connections = copiedNodeData[i].connections.map((connectionId) => nodeIdMapping[connectionId]);
      copiedNodeData[i].connections.forEach((connectionId) => {
        nodeBox.addEdge(connectionId, newNodes[i].id, false);
      })
    }
    //Set all Node Data
    for (let i = 0; i < copiedNodeData.length; i++) {
      newNodes[i].setNodeData(copiedNodeData[i]);
    }
    nodeBox.selectNodes(newNodes);
    nodeBox.refreshAllNodes();
    nodeBox.refreshStyleRules();
  }
}

class RuleMenu {
  constructor() {
    this.ruleList = document.getElementById("ruleList");
    this.menuRuleList = document.getElementById("menuRuleList");
    this.element = document.getElementById("ruleMenu");
    this.ruleList.children[0].addEventListener("click", this.openMenu);
    this.currentRule = null;
    this.fields = {
      "ruleTitleInput": document.getElementById("ruleTitleInput"),
      "ruleStyleTypeInput": document.getElementById("ruleStyleTypeInput"),
      "ruleStyleInput": document.getElementById("ruleStyleInput"),
      "ruleTypeInput": document.getElementById("ruleTypeInput"),
      "ruleTargetInput": document.getElementById("ruleTargetInput"),
      "ruleTargetOptions": document.getElementById("ruleTargetOptions"),
    }
    this.fields["ruleTypeInput"].addEventListener("change", () => { this.updateRuleTargetOptions() });
    $("ruleEditInput").onsubmit = this.handleRuleSave;
    $("ruleEditInput").oninput = () => this.preview();
    document.getElementById("newRuleButton").addEventListener("click", this.handleNewRuleClick);
    document.getElementById("deleteRuleButton").addEventListener("click", () => { this.deleteCurrentRule() })
  }
  updateRuleElements() {
    this.menuRuleList.replaceChildren();
    nodeBox.rules.forEach(rule => this.createNewStyleRule(rule));
  }
  openMenu = () => {
    this.updateRuleElements();
    if (nodeBox.rules.length) this.loadStyleRuleDataIntoMenu(nodeBox.rules[0]);
    else this.handleNewRuleClick();
    this.element.showModal();
  }
  preview() {
    const f = this.fields;
    const sample = chip(f.ruleTargetInput.value || 'Tag');
    styleChip(sample, f.ruleStyleTypeInput.value, f.ruleStyleInput.value);
    $('exampleDisplay').replaceChildren(sample);
    $('deleteRuleButton').hidden = this.currentRule == null;
    for (const row of this.menuRuleList.children) row.classList.toggle('active', +row.dataset.id === this.currentRule);
  }
  updateRuleTargetOptions() {
    this.fields.ruleTargetInput.setCustomValidity('');
    this.fields["ruleTargetInput"].value = '';
    [...this.fields["ruleTargetOptions"].children].forEach((child) => { child.remove() })
    switch (this.fields["ruleTypeInput"].value) {
      case "preconnect":
        nodeBox.nodes.forEach((node) => {
          const newOption = document.createElement("option");
          newOption.value = titleOf(node.nodeData);
          this.fields["ruleTargetOptions"].appendChild(newOption);
        });
        break;
      case "tag":
        nodeBox.getAllTags().forEach((tagText) => {
          const newOption = document.createElement("option");
          newOption.value = tagText;
          this.fields["ruleTargetOptions"].appendChild(newOption);
        });
        break;
    }
  }
  packageRuleData() {
    var targetData = null;
    switch (this.fields['ruleTypeInput'].value) {
      case "preconnect":
        targetData = nodeBox.getNodeByName(this.fields['ruleTargetInput'].value).nodeData.id;
        break;
      case "tag":
        targetData = this.fields['ruleTargetInput'].value;
        break;
    }
    return {
      "id": this.currentRule,
      "title": this.fields['ruleTitleInput'].value,
      "hidden": (this.currentRule != null) ? nodeBox.getRuleDataByID(this.currentRule).hidden : false,
      "styleType": this.fields['ruleStyleTypeInput'].value,
      "style": this.fields['ruleStyleInput'].value,
      "ruleType": this.fields['ruleTypeInput'].value,
      "target": targetData,
    }
  }
  handleRuleSave = e => {
    e.preventDefault();
    if ($('ruleTypeInput').value === 'preconnect' && !nodeBox.getNodeByName($('ruleTargetInput').value)) {
      $('ruleTargetInput').focus();
      $('ruleTargetInput').setCustomValidity('Choose an existing node.');
      $('ruleTargetInput').reportValidity();
      $('ruleTargetInput').oninput = () => $('ruleTargetInput').setCustomValidity('');
      return;
    }
    const data = this.packageRuleData();
    nodeBox.setRuleData(data);
    this.currentRule = data.id;
    this.updateRuleElements();
    this.element.close();
  }
  handleNewRuleClick = e => {
    this.currentRule = null;
    this.fields['ruleTitleInput'].value = '';
    this.fields['ruleStyleTypeInput'].value = 'backgroundColor';
    this.fields['ruleStyleInput'].value = accentHex;
    this.fields.ruleTargetInput.setCustomValidity('');
    this.updateRuleTargetOptions();
    this.preview();
  }
  createNewStyleRule(rule) {
    const row = document.createElement('div');
    row.className = 'styleRule';
    row.dataset.id = rule.id;
    row.draggable = true;
    const edit = button(rule.title, () => this.loadStyleRuleDataIntoMenu(rule), 'grip-vertical');
    edit.style.color = rule.style;
    row.append(edit,button('', () => this.toggleRule(rule), rule.hidden ? 'eye-off':'eye', 'Toggle rule'));
    row.ondragstart = () => this.dragId = rule.id;
    row.ondragover = e => e.preventDefault();
    row.ondrop = e => {
      e.preventDefault();
      const rules = nodeBox.rules;
      const src = rules.indexOf(nodeBox.getRuleDataByID(this.dragId));
      if (src < 0) return;
      rules.splice(rules.indexOf(rule), 0, ...rules.splice(src,1));
      nodeBox.refreshStyleRules();
      this.updateRuleElements();
      this.preview();
    };
    this.menuRuleList.append(row);
  }
  deleteCurrentRule() {
    nodeBox.rules = nodeBox.rules.filter((rule) => rule.id != this.currentRule);
    nodeBox.refreshStyleRules();
    this.updateRuleElements();
    this.handleNewRuleClick();
  }
  loadStyleRuleDataIntoMenu(ruleData) {
    this.currentRule = ruleData.id;
    this.fields["ruleTitleInput"].value = ruleData.title;
    this.fields["ruleStyleTypeInput"].value = ruleData.styleType;
    this.fields["ruleStyleInput"].value = ruleData.style;
    this.fields["ruleTypeInput"].value = ruleData.ruleType;
    this.fields.ruleTargetInput.setCustomValidity('');
    this.updateRuleTargetOptions();
    switch (ruleData.ruleType) {
      case "preconnect":
        this.fields["ruleTargetInput"].value = titleOf(nodeBox.getNodeById(ruleData.target).nodeData);
        break;
      case "tag":
        this.fields["ruleTargetInput"].value = ruleData.target;
        break;
    }
    this.preview();

  }
  toggleRule(rule) {
    rule.hidden = !rule.hidden;
    nodeBox.setRuleData(rule);
    this.updateRuleElements();
    this.preview();
  }
}

class InputMenu {
  constructor(element) {
    this.element = element;
    this.current = null;
    this.element.style.display = 'none';
    this.fields = {
      'id': document.getElementById("idInputField"),
      'name': document.getElementById("nameInputField"),
      'description': document.getElementById("descriptionInputField"),
      'tags': document.getElementById("tagsInputField"),
      'connections': document.getElementById("connectionsInputField"),
    }
    this.element.querySelector('.panelHead').addEventListener('mousedown',this.handleMouseDown);
    this.fields['tags'].children[0].addEventListener("keydown", this.handleTagInput)
    this.tagBox = document.getElementById("tagBox");
    this.tagOptions = document.getElementById("tagOptions");
    for (const key of ['name','description']) {
      const [input,display] = this.fields[key].children;
      input.oninput = () => {
        this.current[key] = input.value;
        if (key === 'name') {
          input.setCustomValidity('');
          nodeBox.getNodeById(this.current.id).setNodeData(this.current);
        }
        mapHistory.textInput();
      };
      display.onkeydown = e => { if (e.key === 'Enter') display.click() };
    }
    $('tagInput').onchange = () => this.commitTag();
    $('write').onclick = () => this.handleLayeredInputClick(this.fields.description);
    $('preview').onclick = () => this.setLayeredInputValue(this.fields.description, this.current.description);
    this.fields['name'].children[1].addEventListener("click", () => { this.handleLayeredInputClick(this.fields['name']) });
    this.fields['description'].children[1].addEventListener("click", () => { this.handleLayeredInputClick(this.fields['description']) });
    this.resizeElement = document.getElementById("nodeInputResizeBox");
    this.resizeElement.addEventListener("mousedown", (e) => {
      e.stopPropagation();
      e.preventDefault();
      document.addEventListener("mousemove", this.handleResize);
      document.addEventListener("mouseup", () => { document.removeEventListener("mousemove", this.handleResize) }, { once: true })
    })
  }
  handleSubmit = () => {
    if (!this.current) return;
    this.commitTag();
    stopPython();
    this.current = null;
    this.element.style.display = 'none';
    if (this.element.classList.contains('expanded')) $('expand').click();
    this.element.classList.remove('floating');
    this.element.style.removeProperty('left');
    this.element.style.removeProperty('top');
    refreshFilters();
  }
  handleMouseDown = e => {
    if (e.button || e.target.closest('button') || innerWidth < 860 || this.element.classList.contains('expanded')) return;
    const box = this.element.getBoundingClientRect();
    const moveMenu = event => {
      this.element.classList.add('floating');
      const left = Math.max(0,Math.min(innerWidth-box.width,box.left+event.clientX-e.clientX));
      const top = Math.max(0,Math.min(innerHeight-this.element.offsetHeight,box.top+event.clientY-e.clientY));
      this.element.style.left = left+'px';
      this.element.style.top = top+'px';
    };
    document.addEventListener('mousemove',moveMenu);
    document.addEventListener('mouseup',() => document.removeEventListener('mousemove',moveMenu),{once:true});
    e.preventDefault();
  }
  handleResize = e => {
    const right = this.element.getBoundingClientRect().right;
    const width = Math.min(innerWidth*.62,Math.max(300,right-e.clientX));
    if (this.element.classList.contains('floating')) this.element.style.left = (right-width)+'px';
    this.element.style.width = width+'px';
  }
  commitTag() {
    const tag = $('tagInput').value.trim();
    $('tagInput').value = '';
    if (!tag || !this.current || this.current.tags.includes(tag)) return;
    this.current.tags.push(tag);
    nodeBox.refreshStyleRules();
    this.refreshTagOptions();
  }
  handleTagInput = e => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      this.commitTag();
    }
  }
  handleLayeredInputClick(element) {
    const inputLayer = element.children[0];
    const displayLayer = element.children[1];
    if (element === this.fields.description) this.mode(true);
    inputLayer.style.display = 'block';
    displayLayer.style.display = 'none';
    inputLayer.focus();
    inputLayer.addEventListener("focusout", () => {
      if (element === this.fields.name && this.current &&
          nodeBox.nodes.some(n => n.id !== this.current.id && inputLayer.value && n.nodeData.name === inputLayer.value)) {
        inputLayer.value = this.current.name = this.previousName;
        nodeBox.getNodeById(this.current.id).setNodeData(this.current);
        notify('That title is already in use. Previous title restored.');
      }
      this.setLayeredInputValue(element, inputLayer.value)
    }, { once: true });
  }
  setLayeredInputValue(element, value) {
    const inputLayer = element.children[0];
    const displayLayer = element.children[1];
    inputLayer.value = value;
    const note = element === this.fields.description;
    if (note) this.mode(false);
    else this.previousName = value;
    renderMath(displayLayer, value || (note ? 'Click to write a note…' : 'Untitled node'));
    displayLayer.classList.toggle('placeholder', !value);
    inputLayer.style.display = 'none';
    displayLayer.style.display = 'block';
  }
  mode(write) {
    $('write').setAttribute('aria-pressed', write);
    $('preview').setAttribute('aria-pressed', !write);
  }
  createNewTag(label) {
    const tag = label.cloneNode(true);
    const text = tag.textContent;
    tag.prepend(icon('tag'));
    tag.append(button('', () => {
      this.current.tags = this.current.tags.filter(t => t !== text);
      nodeBox.refreshStyleRules();
      this.refreshTagOptions();
    },'x','Remove '+text));
    this.tagBox.append(tag);
  }
  refreshLinks() {
    if (!this.current) return;
    const node = nodeBox.getNodeById(this.current.id);
    this.tagBox.replaceChildren();
    for (const label of node.chips.children) this.createNewTag(label);
    const list = this.fields.connections;
    list.replaceChildren();
    const groups = [
      ['Prerequisites', this.current.connections],
      ['Required by', nodeBox.edges.filter(e => e.lid === node.id).map(e => e.hid)]
    ];
    for (const [name,ids] of groups) {
      if (!ids.length) continue;
      const heading = document.createElement('small');
      heading.textContent = name;
      list.append(heading);
      ids.forEach(id => {
        const other = nodeBox.getNodeById(id).nodeData;
        const row = button('', () => navigate(id), 'arrow-right', 'Open '+titleOf(other));
        const text = document.createElement('span');
        renderMath(text,titleOf(other));
        row.prepend(text);
        const entry = document.createElement('div');
        entry.append(row,button('', () => {
          const link = nodeBox.edges.find(edge => name === 'Prerequisites'
            ? edge.hid === node.id && edge.lid === id : edge.lid === node.id && edge.hid === id);
          if (link) nodeBox.removeEdgeByPath(link.edge);
        },'x','Disconnect '+titleOf(other)));
        list.append(entry);
      });
    }
    if (!list.children.length) list.textContent = 'No connections yet';
  }
  populate(nodeData, ensureVisible = true) {
    if (this.current) this.commitTag();
    stopPython();
    this.current = nodeData;
    if (nodeBox.selectedNodes.length && !nodeBox.selectedNodes.some(n => n.id === nodeData.id)) nodeBox.clearSelectedNodes();
    this.fields.id.textContent = '#'+nodeData.id;
    this.setLayeredInputValue(this.fields.name, nodeData.name);
    this.setLayeredInputValue(this.fields.description, nodeData.description);
    $('source').value = nodeData.python || '';
    $('output').textContent = '';
    $('plot').hidden = true;
    $('codeToggle').nextElementSibling.hidden = !nodeData.python;
    this.refreshTagOptions();
    this.refreshLinks();
    this.element.style.display = 'flex';
    $('nodeInputMenu').scrollTop = 0;
    if (innerWidth < 860) document.body.classList.add('collapsed');
    refreshFilters();
    const selected = nodeBox.getNodeById(nodeData.id);
    if (ensureVisible && !inView(selected)) nodeBox.centerOnNode(nodeData.id);
  }
  refreshTagOptions() {
    //clear all tag options
    [...this.tagOptions.children].forEach((child) => { child.remove() })
    nodeBox.getAllTags().forEach((tagText) => {
      const newTagOption = document.createElement("option");
      newTagOption.value = tagText;
      this.tagOptions.appendChild(newTagOption);
    })
  }
}

const nodeBox = new NodeBox();
const rcMenu = new rightClickMenu(document.getElementById("rcMenu"));
const nodeInputMenu = new InputMenu(document.getElementById("nodeMenu"));
const ruleMenu = new RuleMenu();
