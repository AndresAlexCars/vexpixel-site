// Ajustes como página propia (/ajustes). Usa el mismo panel y las mismas preferencias guardadas.
import { loadSettings, saveSettings, resetSettings, applyAppearance, normalize } from './settings.js';
import { setLanguage, translateDom, t } from './i18n.js';
import { initSettingsPanel } from './settingsPanel.js';

let settings = loadSettings();
applyAppearance(settings);
if (settings.lang) setLanguage(settings.lang);
translateDom();

const dialog = document.getElementById('settings');
let panel = null;

function aplicar() {
  applyAppearance(settings);
  if (settings.lang) setLanguage(settings.lang);
  translateDom();
  panel?.sync();
}

function update(partial) {
  settings = { ...settings, ...partial };
  saveSettings(settings);
  aplicar();
}

panel = initSettingsPanel({
  dialog,
  getSettings: () => settings,
  update,
  onReset: () => {
    if (!window.confirm(t('settings.resetAsk'))) return;
    settings = resetSettings();
    aplicar();
  },
  onExport: async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(settings, null, 2));
      window.alert(t('settings.copied'));
    } catch {
      window.alert(t('settings.copyFail'));
    }
  },
  onClearHistory: () => window.alert('Historial borrado.'),
  provider: 'cloudflare',
  appName: 'VexPixel',
  count: () => 0,
  onDownload: () => {
    const blob = new Blob([JSON.stringify(settings, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'vexpixel-ajustes.json';
    a.click();
  },
  onImport: async (file) => {
    try {
      settings = normalize(JSON.parse(await file.text()));
      saveSettings(settings);
      aplicar();
    } catch {
      window.alert('El archivo no es válido.');
    }
  },
});

panel.open();
// Al cerrar, volver a la galería
dialog.addEventListener('close', () => { location.href = '/'; });
