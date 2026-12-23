// Webpack rewrites its supported `global` identifier to the actual realm's
// global runtime. ProvidePlugin injects this export before dependent modules
// execute, including libraries that read globalThis during static imports.
// No window, document, network, storage or native capability is fabricated.
module.exports = global;
