# USB Lab on GitHub Pages

USB 韌體工具與錄放音測試：<https://comtrue2013.github.io/usb-audio-lab/>

2026-12-02 從 <https://usb-audio-lab.comtrue2013.workers.dev/> 搬移公開靜態工具，保留原站 v0.26.1124.1 的 HID、ISP、暫存器、SPI Flash 與音訊功能。檔案使用相對路徑，可部署到 GitHub Pages 的 `/usb-audio-lab/` 子路徑。`.nojekyll` 停用 Jekyll 處理。

## 私人紀錄與儲存

- 私人紀錄、登入及問題追蹤繼續在原站執行；「測試紀錄」提供原站入口。
- Pages 上的新測試結果與診斷僅儲存於目前瀏覽器，可下載 JSON；不會自動上傳原站。原站 API 不支援跨來源請求，GitHub Pages 也無法執行該後端。
- 不同來源的 localStorage 與裝置授權不共用。原站本機資料請先在原站匯出；新站第一次使用需重新允許 USB／音訊裝置。
- 此儲存庫只包含原站公開提供的靜態檔案，未搬移私人紀錄、資料庫或登入憑證。

## 部署

GitHub **Settings → Pages → Deploy from a branch**，選擇 **main / (root)**。每次推送 main 後由 GitHub Pages 更新。

## 本機執行

在儲存庫目錄執行 `python -m http.server 3000`，開啟 <http://localhost:3000/>。本機會顯示原有的模擬裝置按鈕，可檢查操作介面；實際 USB 與錄音需在連接裝置的 Chrome／Edge 測試。
