// Must run before prism-core is evaluated: stops Prism from auto-highlighting
// and from installing its own worker message handler.
globalThis.Prism = { manual: true, disableWorkerMessageHandler: true };
