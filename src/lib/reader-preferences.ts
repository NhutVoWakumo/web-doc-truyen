export type ReaderFont = "classic" | "palatino" | "baskerville" | "charter" | "modern";

export type ReaderPreferences = {
  fontSize: number;
  font: ReaderFont;
  dataSaver: boolean;
  tapToScroll: boolean;
};

export const readerFontOptions: Array<{ id: ReaderFont; label: string; stack: string }> = [
  { id: "classic", label: "Cổ điển", stack: "Georgia, 'Times New Roman', serif" },
  { id: "palatino", label: "Palatino", stack: "'Palatino Linotype', Palatino, 'Book Antiqua', serif" },
  { id: "baskerville", label: "Baskerville", stack: "Baskerville, 'Iowan Old Style', Georgia, serif" },
  { id: "charter", label: "Charter", stack: "Charter, 'Bitstream Charter', Georgia, serif" },
  { id: "modern", label: "Hiện đại", stack: "ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" },
];

export const defaultReaderPreferences: ReaderPreferences = { fontSize: 20, font: "classic", dataSaver: true, tapToScroll: false };

const storageKey = "xian-reader:preferences:v1";
let currentPreferences = defaultReaderPreferences;
let preferencesLoaded = false;

export function readReaderPreferences(): ReaderPreferences {
  if (typeof window === "undefined") return defaultReaderPreferences;
  try {
    const stored = JSON.parse(window.localStorage.getItem(storageKey) ?? "null") as Partial<ReaderPreferences> | null;
    const font = readerFontOptions.some((option) => option.id === stored?.font) ? stored!.font! : defaultReaderPreferences.font;
    const fontSize = Math.min(28, Math.max(16, Number(stored?.fontSize) || defaultReaderPreferences.fontSize));
    return { font, fontSize, dataSaver: stored?.dataSaver !== false, tapToScroll: stored?.tapToScroll === true };
  } catch {
    return defaultReaderPreferences;
  }
}

export function writeReaderPreferences(preferences: ReaderPreferences) {
  currentPreferences = preferences;
  preferencesLoaded = true;
  window.localStorage.setItem(storageKey, JSON.stringify(preferences));
  window.dispatchEvent(new CustomEvent("reader-preferences-change", { detail: preferences }));
}

export function readerPreferencesSnapshot() {
  if (typeof window !== "undefined" && !preferencesLoaded) {
    currentPreferences = readReaderPreferences();
    preferencesLoaded = true;
  }
  return currentPreferences;
}

export function readerPreferencesServerSnapshot() {
  return defaultReaderPreferences;
}

export function subscribeReaderPreferences(callback: () => void) {
  const sync = (event: Event) => {
    currentPreferences = (event as CustomEvent<ReaderPreferences>).detail ?? readReaderPreferences();
    preferencesLoaded = true;
    callback();
  };
  window.addEventListener("reader-preferences-change", sync);
  window.addEventListener("storage", sync);
  return () => {
    window.removeEventListener("reader-preferences-change", sync);
    window.removeEventListener("storage", sync);
  };
}

export function readerFontStack(font: ReaderFont) {
  return readerFontOptions.find((option) => option.id === font)?.stack ?? readerFontOptions[0].stack;
}
