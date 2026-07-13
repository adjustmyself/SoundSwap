# SoundSwap

使用 ffmpeg 將影像檔(mp4)的聲音替換成指定的聲音檔(mp3)的桌面小工具。

## 功能

- **選擇 ffmpeg 資料夾**:因為 ffmpeg 沒有設定環境變數,第一次使用時選擇 `ffmpeg.exe` 所在的資料夾,程式會**記憶**下來,下次開啟自動帶入。
- **選擇影像檔 / 聲音檔**:分別挑選要保留畫面的影像檔,以及要套用的聲音檔。
- **合併**:按下「合併」後,ffmpeg 會把影像的聲音換成選定的 mp3(影像不重新編碼,速度快)。
- **另存**:合併完成後,自行選擇要儲存的位置與檔名。

## 使用方式

```bash
npm install   # 第一次需要安裝 electron
npm start      # 啟動程式
```

## 運作原理

按下合併時執行的指令大致為:

```
ffmpeg -y -i 影像.mp4 -i 聲音.mp3 -map 0:v:0 -map 1:a:0 -c:v copy -c:a aac -shortest 輸出.mp4
```

- `-map 0:v:0`:取影像檔的視訊軌
- `-map 1:a:0`:取聲音檔的音軌
- `-c:v copy`:視訊不重新編碼(快)
- `-shortest`:以較短的一方為長度

## 設定檔位置

記憶的 ffmpeg 資料夾存放於 Electron 的 userData 目錄:
`%APPDATA%\SoundSwap\config.json`
