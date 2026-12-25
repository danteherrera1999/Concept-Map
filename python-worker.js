// A fresh worker per explicit Run keeps long calculations off the UI thread.
// Pyodide is a runtime, not a security boundary. Run only trusted code.
self.onmessage = async ({ data: source }) => {
  const base = 'https://cdn.jsdelivr.net/pyodide/v0.27.7/full/';
  const logs = [];
  try {
    importScripts(base + 'pyodide.js');
    const py = await loadPyodide({
      indexURL: base,
      stdout: (s) => logs.push(s),
      stderr: (s) => logs.push(s),
    });
    postMessage({ text: 'Loading imports…' });
    await py.loadPackagesFromImports(source, { messageCallback: () => {} });
    postMessage({ text: 'Running…' });
    py.runPython("import os; os.environ['MPLBACKEND'] = 'Agg'");
    if (py.loadedPackages.matplotlib) {
      py.runPython('import matplotlib.pyplot as plt; plt.show = lambda *args, **kwargs: None');
    }
    const value = await py.runPythonAsync(source);

    const plot = py.runPython(`
import sys, io, base64
def _map_plot():
    if 'matplotlib.pyplot' in sys.modules:
        import matplotlib.pyplot as plt
        if plt.get_fignums():
            buf = io.BytesIO()
            plt.savefig(buf, format='png', bbox_inches='tight')
            return base64.b64encode(buf.getvalue()).decode()
_map_plot()
`);
    if (!plot && value != null) logs.push(String(value));
    postMessage({ done: true, text: logs.join('\n') || (plot ? '' : 'Done'), plot });
  } catch (err) {
    postMessage({ done: true, text: logs.concat(String(err)).join('\n') });
  }
};
