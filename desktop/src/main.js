const { app, BrowserWindow, shell, session } = require('electron');
const path = require('path');

const IS_DEV   = process.env.NODE_ENV === 'development' || process.env.ELECTRON_DEV === '1';
const APP_URL  = IS_DEV ? 'http://localhost:3000' : 'https://www.questquestquest.app';
const PROTOCOL = 'daylab'; // kept from Day Lab: Supabase's sign-in redirect uses it

app.setAsDefaultProtocolClient(PROTOCOL);

let win;

function createWindow() {
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 16 },
    backgroundColor: '#0a0a0a',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
    },
    show: false,
  });

  win.loadURL(APP_URL);
  win.once('ready-to-show', () => win.show());

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!url.startsWith(APP_URL)) { shell.openExternal(url); return { action: 'deny' }; }
    return { action: 'allow' };
  });

  win.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith(PROTOCOL + '://')) {
      event.preventDefault();
      win.loadURL(APP_URL + url.slice(PROTOCOL.length + 2));
    }
  });
}

app.on('open-url', (event, url) => {
  event.preventDefault();
  if (win && url.startsWith(PROTOCOL + '://')) {
    win.loadURL(APP_URL + url.slice(PROTOCOL.length + 2));
    win.focus();
  }
});

app.whenReady().then(async () => {
  // Clear cached CSS/JS so color and style updates are always fresh
  await session.defaultSession.clearCache();

  session.defaultSession.webRequest.onBeforeSendHeaders((details, callback) => {
    callback({ requestHeaders: { ...details.requestHeaders, 'User-Agent': 'DayLab/1.0 Electron' } });
  });
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
