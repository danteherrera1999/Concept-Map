# Concept Map

The site runs directly on GitHub Pages. Keep this folder together, including `assets` and `Examples`. To run locally, start `python3 -m http.server 3000` inside this directory and visit http://localhost:3000/. Use HTTP so the examples, icons, MathJax extensions and Python worker can load.

## Working with a map

- On the first visit, an editable Quantum Mechanics starter opens. **Load example** includes the full original Quantum Mechanics file and the other five examples. The original `?sheet=Quantum%20Mechanics` link also works.
- This browser keeps one map under the original `sessionData` key. **Export** downloads a JSON copy including your recent edits. Export before clearing the map, switching maps or moving to another device. Browser storage is specific to the site address.
- Click a dot or title to open its note. Click the title or note to edit it. Click away to typeset LaTeX. Use `$…$` for inline math or `$$…$$` for display math. Drag the panel heading to undock it, drag the left edge to resize it, or use the expand control.
- Double-click empty space to create a node. Drag from a node's **top** handle to a concept that requires it, or from the **bottom** handle to a prerequisite. You can also use **+** beside Connected nodes. Right-click a line to remove it.
- Drag the background to pan. Scroll or pinch to zoom. **F** fits the whole map, **Ctrl/Cmd+K** finds a node. On dense maps use search or zoom in to read individual labels.
- Shift-click nodes or draw a box with Shift-drag or right-drag. Move or copy and paste the group, or right-click to tag or delete it. Right-click a node to highlight its prerequisite chain.
- Type a tag and press Enter, or choose a suggestion. Hold **Alt** or click **Show tags** to display tags on the map. Sidebar tags highlight matching nodes. **Style rules** controls chip fill, outline and text. Drag rules to reorder them. The first matching rule for a property wins.
- The **?** button lists all shortcuts.

## Optional Python

Each node has one Python cell below its connections. **Run** starts a fresh Pyodide worker. It downloads Pyodide 0.27.7 and supported packages from jsDelivr as needed. Run only trusted code. The worker keeps computation off the interface thread and has browser network access. Imported scripts never run automatically. Stop, closing the panel or switching nodes ends the worker.

Source is saved with the node. Output, interpreter state and the latest Matplotlib figure are temporary. Try this in a cell.

```python
import matplotlib.pyplot as plt
import numpy as np

x = np.linspace(-4, 4, 200)
plt.plot(x, np.exp(-x**2))
plt.xlabel("x")
plt.ylabel("Relative probability density")
```

## Compatibility and checks

The original `Node`, `NodeBox`, `Edge`, context menu, rule and input classes live in `main.js`. `workspace.js` handles the toolbar, minimap, dialogs, filters, starter and Python controls. Each node's `connections` array still contains the IDs of its direct prerequisites. Width and height round-trip in JSON, while the canvas draws dots. Legacy background and border rules now style tag chips.

With the server running, run `node tests/maps.cjs` in an environment with Playwright and Chromium available. Set `CHROMIUM_PATH` to use an installed Chromium binary. The check imports the six examples and Proofs, downloads each export and compares nodes, edges and style rules. It also checks note editing, tag visibility and rejected imports.

Inter, Lucide icons, MathJax 4.1.3 and the New Computer Modern MathJax font data are served locally. Their licenses are in `assets`.
