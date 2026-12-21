const { app, BrowserWindow, ipcMain, shell } = require('electron');
const http = require('node:http');
const path = require('node:path');
const crypto = require('node:crypto');

function getGoogleDesktopClientId() {
  try {
    const config = require('./config.json');
    return typeof config.googleDesktopClientId === 'string' ? config.googleDesktopClientId.trim() : '';
  } catch {
    return '';
  }
}
function b64url(value) { return value.toString('base64url'); }
function safeEqual(a, b) {
  const left = Buffer.from(String(a || ''));
  const right = Buffer.from(String(b || ''));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}
function decodeJwtPayload(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new Error('استجابة Google غير صالحة.');
  return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
}

async function requestAuthorizationCode({ clientId, state, nonce, verifier, challenge }) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let redirectUri = '';
    let timeout;
    const server = http.createServer((request, response) => {
      const callback = new URL(request.url || '/', redirectUri || 'http://127.0.0.1');
      if (request.method !== 'GET' || callback.pathname !== '/oauth2/callback') {
        response.writeHead(404); response.end('Not found'); return;
      }
      const code = callback.searchParams.get('code');
      const error = callback.searchParams.get('error');
      if (!safeEqual(callback.searchParams.get('state'), state)) {
        response.writeHead(400, {'Content-Type':'text/html; charset=utf-8'});
        response.end('<html lang="ar"><meta charset="utf-8"><body dir="rtl">تعذر التحقق من طلب الدخول. أغلق الصفحة وحاول مجدداً.</body></html>');
        finish(new Error('فشل التحقق الأمني من استجابة Google.')); return;
      }
      if (error || !code) {
        response.writeHead(400, {'Content-Type':'text/html; charset=utf-8'});
        response.end('<html lang="ar"><meta charset="utf-8"><body dir="rtl">لم يكتمل تسجيل الدخول. يمكنك إغلاق الصفحة والعودة إلى مدرستي.</body></html>');
        finish(new Error(error || 'لم تُرجع Google رمز تسجيل الدخول.')); return;
      }
      response.writeHead(200, {'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
      response.end('<html lang="ar"><meta charset="utf-8"><body dir="rtl" style="font-family:sans-serif;text-align:center;padding:3rem"><h2>تمت المصادقة بنجاح</h2><p>يمكنك إغلاق هذه الصفحة والعودة إلى تطبيق مدرستي.</p></body></html>');
      finish(null, {code, redirectUri});
    });
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      if (timeout) clearTimeout(timeout);
      if (server.listening) server.close();
      if (error) reject(error); else resolve(result);
    };
    server.once('error', finish);
    server.listen(0, '127.0.0.1', async () => {
      const address = server.address();
      if (!address || typeof address === 'string') { finish(new Error('تعذر تشغيل قناة تسجيل الدخول المحلية.')); return; }
      redirectUri = 'http://127.0.0.1:' + address.port + '/oauth2/callback';
      const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      url.searchParams.set('client_id', clientId);
      url.searchParams.set('redirect_uri', redirectUri);
      url.searchParams.set('response_type', 'code');
      url.searchParams.set('scope', 'openid email profile');
      url.searchParams.set('state', state);
      url.searchParams.set('nonce', nonce);
      url.searchParams.set('code_challenge', challenge);
      url.searchParams.set('code_challenge_method', 'S256');
      url.searchParams.set('prompt', 'select_account');
      timeout = setTimeout(() => finish(new Error('انتهت مهلة تسجيل الدخول. حاول مرة أخرى.')), 5 * 60 * 1000);
      try { await shell.openExternal(url.toString()); }
      catch { finish(new Error('تعذر فتح متصفح النظام لتسجيل الدخول.')); }
    });
  });
}

async function signInWithGoogleInSystemBrowser() {
  const clientId = getGoogleDesktopClientId();
  if (!clientId || !clientId.endsWith('.apps.googleusercontent.com')) {
    throw new Error('تسجيل Google لنسخة Windows غير مهيأ بعد. يلزم إعداد GOOGLE_DESKTOP_CLIENT_ID ثم إعادة بناء البرنامج.');
  }
  const verifier = b64url(crypto.randomBytes(64));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  const state = b64url(crypto.randomBytes(32));
  const nonce = b64url(crypto.randomBytes(32));
  const authorization = await requestAuthorizationCode({clientId, state, nonce, verifier, challenge});
  const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: {'Content-Type':'application/x-www-form-urlencoded'},
    body: new URLSearchParams({
      client_id: clientId, code: authorization.code, code_verifier: verifier,
      grant_type: 'authorization_code', redirect_uri: authorization.redirectUri,
    }),
  });
  const tokens = await tokenResponse.json().catch(() => ({}));
  if (!tokenResponse.ok || typeof tokens.id_token !== 'string') {
    throw new Error('رفضت Google تبادل رمز الدخول. تحقق من إعداد OAuth Desktop Client.');
  }
  const claims = decodeJwtPayload(tokens.id_token);
  const audOk = claims.aud === clientId || (Array.isArray(claims.aud) && claims.aud.includes(clientId));
  if (!audOk || claims.nonce !== nonce ||
      !['accounts.google.com','https://accounts.google.com'].includes(claims.iss) ||
      Number(claims.exp || 0) <= Math.floor(Date.now()/1000)) {
    throw new Error('تعذر التحقق من هوية Google المستلمة.');
  }
  return {idToken: tokens.id_token};
}

ipcMain.handle('auth:google-sign-in', async () => {
  try { return await signInWithGoogleInSystemBrowser(); }
  catch (error) { return {error: error instanceof Error ? error.message : 'تعذر تسجيل الدخول بحساب Google.'}; }
});

function createMainWindow() {
  const win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 980, minHeight: 680,
    show: false, autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true,
    },
  });
  win.webContents.setWindowOpenHandler(({url}) => {
    try {
      const target = new URL(url);
      if (target.protocol === 'https:' || target.protocol === 'mailto:') void shell.openExternal(url);
    } catch {}
    return {action:'deny'};
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) {
      event.preventDefault();
      try {
        const target = new URL(url);
        if (target.protocol === 'https:' || target.protocol === 'mailto:') void shell.openExternal(url);
      } catch {}
    }
  });
  win.once('ready-to-show', () => win.show());
  void win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
}
app.setAppUserModelId('com.madrasati.school.desktop');
app.whenReady().then(() => {
  createMainWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createMainWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
