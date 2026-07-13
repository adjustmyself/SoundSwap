const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const os = require('os');

const CONFIG_PATH = path.join(app.getPath('userData'), 'config.json');

// ---- 設定檔讀寫(記憶 ffmpeg 資料夾位置) ----
function loadConfig() {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));
  } catch {
    return {};
  }
}

function saveConfig(cfg) {
  try {
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), 'utf-8');
  } catch (e) {
    console.error('無法儲存設定檔:', e);
  }
}

// 在資料夾中找出 ffmpeg 執行檔的完整路徑
function resolveFfmpeg(folder) {
  if (!folder) return null;
  const exe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  const candidates = [
    path.join(folder, exe),
    path.join(folder, 'bin', exe),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

// ffprobe 與 ffmpeg 放在同一資料夾,用來偵測影像的視訊編碼
function resolveFfprobe(ffmpegPath) {
  if (!ffmpegPath) return null;
  const exe = process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe';
  const p = path.join(path.dirname(ffmpegPath), exe);
  return fs.existsSync(p) ? p : null;
}

// 偵測影像檔第一條視訊軌的編碼名稱(例如 h264、vp9)。偵測不到回傳 null
function probeVideoCodec(ffprobePath, video) {
  return new Promise((resolve) => {
    if (!ffprobePath) return resolve(null);
    const args = [
      '-v', 'error',
      '-select_streams', 'v:0',
      '-show_entries', 'stream=codec_name',
      '-of', 'default=nw=1:nk=1',
      video,
    ];
    let out = '';
    const p = spawn(ffprobePath, args);
    p.stdout.on('data', (d) => (out += d.toString()));
    p.on('error', () => resolve(null));
    p.on('close', () => resolve(out.trim().split(/\s+/)[0] || null));
  });
}

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 720,
    height: 640,
    minWidth: 560,
    minHeight: 560,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadFile('index.html');
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// ---- IPC ----

// 取得目前記憶的 ffmpeg 資料夾與是否有效
ipcMain.handle('get-config', () => {
  const cfg = loadConfig();
  const ffmpegPath = resolveFfmpeg(cfg.ffmpegFolder);
  return { ffmpegFolder: cfg.ffmpegFolder || '', ffmpegValid: !!ffmpegPath };
});

// 選擇 ffmpeg 資料夾並記憶
ipcMain.handle('pick-ffmpeg-folder', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: '選擇 ffmpeg 所在的資料夾',
    properties: ['openDirectory'],
  });
  if (res.canceled || res.filePaths.length === 0) return { canceled: true };

  const folder = res.filePaths[0];
  const ffmpegPath = resolveFfmpeg(folder);
  const cfg = loadConfig();
  cfg.ffmpegFolder = folder;
  saveConfig(cfg);

  return { canceled: false, ffmpegFolder: folder, ffmpegValid: !!ffmpegPath };
});

// 選擇影像檔
ipcMain.handle('pick-video', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: '選擇影像檔案',
    properties: ['openFile'],
    filters: [
      { name: '影像檔', extensions: ['mp4', 'mov', 'mkv', 'avi', 'webm', 'm4v'] },
      { name: '所有檔案', extensions: ['*'] },
    ],
  });
  if (res.canceled || res.filePaths.length === 0) return { canceled: true };
  return { canceled: false, filePath: res.filePaths[0] };
});

// 選擇聲音檔
ipcMain.handle('pick-audio', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: '選擇聲音檔案',
    properties: ['openFile'],
    filters: [
      { name: '聲音檔', extensions: ['mp3', 'aac', 'wav', 'm4a', 'flac', 'ogg', 'opus', 'webm'] },
      { name: '所有檔案', extensions: ['*'] },
    ],
  });
  if (res.canceled || res.filePaths.length === 0) return { canceled: true };
  return { canceled: false, filePath: res.filePaths[0] };
});

// 執行合併:把影像的聲音換成選定的音檔,先輸出到暫存檔
// outputFormat: 'keep' 維持原格式(複製視訊,秒速無損) / 'mp4' 強制輸出 MP4(必要時重新編碼)
ipcMain.handle('merge', async (_evt, { video, audio, outputFormat }) => {
  const cfg = loadConfig();
  const ffmpegPath = resolveFfmpeg(cfg.ffmpegFolder);
  if (!ffmpegPath) {
    return { ok: false, error: '找不到 ffmpeg,請先選擇 ffmpeg 所在的資料夾。' };
  }
  if (!video || !audio) {
    return { ok: false, error: '請先選擇影像檔與聲音檔。' };
  }

  const srcExt = (path.extname(video) || '.mp4').toLowerCase();
  const forceMp4 = outputFormat === 'mp4';
  const ext = forceMp4 ? '.mp4' : srcExt;
  const tmpOut = path.join(
    os.tmpdir(),
    `merged_${Date.now()}${ext}`
  );

  let videoArgs;
  let audioCodec;
  let reencoded = false;

  if (forceMp4) {
    // MP4 用 AAC 音訊;視訊若已是 H.264 就直接複製,否則重新編碼成 H.264
    audioCodec = 'aac';
    const codec = await probeVideoCodec(resolveFfprobe(ffmpegPath), video);
    if (codec === 'h264') {
      videoArgs = ['-c:v', 'copy'];
    } else {
      // 來源不是 H.264(或偵測不到)→ 重新編碼,確保 mp4 通用相容
      reencoded = true;
      videoArgs = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p'];
    }
  } else {
    // 維持原容器:webm 只吃 Opus/Vorbis,其他容器用 aac;視訊一律複製不重編
    audioCodec = ext === '.webm' ? 'libopus' : 'aac';
    videoArgs = ['-c:v', 'copy'];
  }

  // -map 0:v 取影像的視訊軌;-map 1:a 取聲音檔的音軌
  const args = [
    '-y',
    '-i', video,
    '-i', audio,
    '-map', '0:v:0',
    '-map', '1:a:0',
    ...videoArgs,
    '-c:a', audioCodec,
    '-shortest',
    tmpOut,
  ];

  return await new Promise((resolve) => {
    let stderr = '';
    const proc = spawn(ffmpegPath, args);

    proc.stderr.on('data', (d) => {
      stderr += d.toString();
      // 把 ffmpeg 進度輸出即時傳回畫面
      if (mainWindow) mainWindow.webContents.send('merge-progress', d.toString());
    });

    proc.on('error', (err) => {
      resolve({ ok: false, error: '無法啟動 ffmpeg:' + err.message });
    });

    proc.on('close', (code) => {
      if (code === 0 && fs.existsSync(tmpOut)) {
        resolve({ ok: true, tmpPath: tmpOut, ext, reencoded });
      } else {
        resolve({ ok: false, error: 'ffmpeg 執行失敗 (code ' + code + ')\n' + stderr.slice(-1500) });
      }
    });
  });
});

// 合併後選擇儲存位置,把暫存檔複製過去
ipcMain.handle('save-as', async (_evt, { tmpPath, suggestName }) => {
  if (!tmpPath || !fs.existsSync(tmpPath)) {
    return { ok: false, error: '找不到合併後的暫存檔,請重新合併。' };
  }
  const res = await dialog.showSaveDialog(mainWindow, {
    title: '儲存合併後的檔案',
    defaultPath: suggestName || 'merged.mp4',
    filters: [{ name: '影像檔', extensions: ['mp4', 'mov', 'mkv', 'webm'] }],
  });
  if (res.canceled || !res.filePath) return { canceled: true };

  try {
    fs.copyFileSync(tmpPath, res.filePath);
    fs.unlink(tmpPath, () => {}); // 清掉暫存
    return { ok: true, savedPath: res.filePath };
  } catch (e) {
    return { ok: false, error: '儲存失敗:' + e.message };
  }
});
