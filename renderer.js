const $ = (id) => document.getElementById(id);

const state = {
  ffmpegValid: false,
  video: '',
  audio: '',
  tmpPath: '',
  outExt: '',
};

function setPath(el, value, emptyText) {
  if (value) {
    el.textContent = value;
    el.classList.remove('empty');
  } else {
    el.textContent = emptyText;
    el.classList.add('empty');
  }
}

function updateMergeBtn() {
  $('mergeBtn').disabled = !(state.ffmpegValid && state.video && state.audio);
}

function setFfmpegBadge(valid) {
  const badge = $('ffmpegBadge');
  if (valid) {
    badge.textContent = '已就緒';
    badge.className = 'badge ok';
  } else {
    badge.textContent = '找不到 ffmpeg';
    badge.className = 'badge bad';
  }
}

function baseName(p) {
  return p.split(/[\\/]/).pop();
}

function replaceExt(name, ext) {
  return name.replace(/\.[^.\\/]+$/, '') + ext;
}

function updateFormatHint() {
  const mode = $('outputFormat').value;
  $('formatHint').textContent =
    mode === 'mp4'
      ? '輸出通用 MP4。若來源不是 H.264 會重新編碼影像,較花時間。'
      : '與來源同容器,直接複製畫面、秒速完成。';
}
$('outputFormat').addEventListener('change', updateFormatHint);

// 啟動時載入記憶的 ffmpeg 資料夾
async function init() {
  const cfg = await window.api.getConfig();
  if (cfg.ffmpegFolder) {
    setPath($('ffmpegPath'), cfg.ffmpegFolder, '尚未選擇 ffmpeg 資料夾');
  }
  state.ffmpegValid = cfg.ffmpegValid;
  setFfmpegBadge(cfg.ffmpegValid);
  if (cfg.ffmpegFolder && !cfg.ffmpegValid) {
    setStatus('記憶的資料夾中找不到 ffmpeg.exe,請重新選擇。', 'err');
  }
  updateMergeBtn();
}

function setStatus(text, cls = '') {
  const el = $('status');
  el.textContent = text;
  el.className = 'status' + (cls ? ' ' + cls : '');
}

$('ffmpegBtn').addEventListener('click', async () => {
  const res = await window.api.pickFfmpegFolder();
  if (res.canceled) return;
  setPath($('ffmpegPath'), res.ffmpegFolder, '尚未選擇 ffmpeg 資料夾');
  state.ffmpegValid = res.ffmpegValid;
  setFfmpegBadge(res.ffmpegValid);
  if (!res.ffmpegValid) {
    setStatus('此資料夾中找不到 ffmpeg.exe,請確認位置。', 'err');
  } else {
    setStatus('ffmpeg 已設定並記憶。', 'ok');
  }
  updateMergeBtn();
});

$('videoBtn').addEventListener('click', async () => {
  const res = await window.api.pickVideo();
  if (res.canceled) return;
  state.video = res.filePath;
  setPath($('videoPath'), res.filePath, '尚未選擇影像檔');
  resetOutput();
  updateMergeBtn();
});

$('audioBtn').addEventListener('click', async () => {
  const res = await window.api.pickAudio();
  if (res.canceled) return;
  state.audio = res.filePath;
  setPath($('audioPath'), res.filePath, '尚未選擇聲音檔');
  resetOutput();
  updateMergeBtn();
});

function resetOutput() {
  state.tmpPath = '';
  $('saveBtn').classList.add('hidden');
}

$('mergeBtn').addEventListener('click', async () => {
  const outputFormat = $('outputFormat').value;
  $('mergeBtn').disabled = true;
  $('saveBtn').classList.add('hidden');
  $('log').style.display = 'block';
  $('log').textContent = '';
  setStatus(
    outputFormat === 'mp4'
      ? '合併中…(輸出 MP4,必要時會重新編碼影像,可能較久)'
      : '合併中,請稍候…',
    ''
  );

  const res = await window.api.merge({
    video: state.video,
    audio: state.audio,
    outputFormat,
  });

  if (res.ok) {
    state.tmpPath = res.tmpPath;
    state.outExt = res.ext || '';
    const note = res.reencoded ? '(已重新編碼為 H.264)' : '';
    setStatus('✓ 合併完成' + note + '!請點下方按鈕選擇儲存位置。', 'ok');
    $('saveBtn').classList.remove('hidden');
  } else {
    setStatus(res.error, 'err');
  }
  updateMergeBtn();
});

$('saveBtn').addEventListener('click', async () => {
  const name = state.outExt
    ? replaceExt(baseName(state.video), state.outExt)
    : baseName(state.video);
  const suggest = 'merged_' + name;
  const res = await window.api.saveAs({ tmpPath: state.tmpPath, suggestName: suggest });
  if (res.canceled) return;
  if (res.ok) {
    setStatus('✓ 已儲存至:' + res.savedPath, 'ok');
    resetOutput();
  } else {
    setStatus(res.error, 'err');
  }
});

// ffmpeg 進度輸出
window.api.onProgress((text) => {
  const log = $('log');
  log.textContent = (log.textContent + text).slice(-4000);
  log.scrollTop = log.scrollHeight;
});

init();
