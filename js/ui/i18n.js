// All user-facing text lives here. To translate the app later, add another
// dictionary (e.g. `es`) and set `lang`.

const STRINGS = {
  en: {
    appName: 'Soundboard Director',
    schemes: 'Schemes',
    noSchemes: 'No schemes yet. Create one or load the demo.',
    newScheme: 'New scheme',
    loadDemo: 'Load demo scheme',
    buildingDemo: 'Building demo…',
    edit: 'Edit',
    delete: 'Delete',
    open: 'Open',
    confirmDelete: 'Delete the scheme "{name}"? This cannot be undone.',
    padsCount: '{n} pads',
    beatsShort: '{n} beats/bar',
    back: 'Back',
    save: 'Save',
    cancel: 'Cancel',
    name: 'Name',
    bpm: 'BPM',
    beatsPerBar: 'Beats per bar',
    pads: 'Pads',
    addSounds: 'Add sounds',
    noPads: 'No pads yet. Add sounds from your phone.',
    formatTip: 'Tip: use WAV or FLAC. MP3 adds silence at the start and end, which breaks seamless loops.',
    mp3Warning: '"{file}" is an MP3. MP3 adds silence at the edges, so it may not loop seamlessly. WAV or FLAC is recommended.',
    label: 'Label',
    colour: 'Colour',
    kind: 'Kind',
    loop: 'Loop',
    oneshot: 'One-shot',
    mode: 'Mode',
    toggle: 'Toggle',
    hold: 'Hold',
    quantize: 'Quantize',
    bar: 'Next bar',
    beat: 'Next beat',
    instant: 'Instant',
    volume: 'Volume',
    moveUp: 'Move up',
    moveDown: 'Move down',
    replace: 'Replace',
    remove: 'Remove',
    file: 'File',
    nameRequired: 'Give the scheme a name.',
    bpmInvalid: 'BPM must be between 20 and 300.',
    bpbInvalid: 'Beats per bar must be between 1 and 16.',
    unsaved: 'Discard unsaved changes?',
    play: 'Play',
    stop: 'Stop',
    allOff: 'All off',
    loading: 'Loading sounds…',
    tapToStart: 'Tap to enable sound',
    loopFitWarning: '"{label}" was {pct}% off a whole number of bars; fitted to {bars} bar(s). Check the tempo or the file.',
    loadError: '"{label}" could not be loaded: {error}',
    dismiss: 'Dismiss',
    emptyScheme: 'This scheme has no pads. Edit it to add sounds.',
    offline: 'Ready to use offline.',
  },
};

const lang = 'en';

export function t(key, params = {}) {
  const s = STRINGS[lang][key] ?? STRINGS.en[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k) => params[k] ?? '');
}

/** Fill every [data-i18n] element's text from the current language. */
export function applyStatic(root = document) {
  document.documentElement.lang = lang;
  for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
}
