import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import "./App.css";

type ScanSummary = {
  files_seen: number;
  unchanged: number;
  added: number;
  moved: number;
  copied: number;
  edited: number;
  missing: number;
};

function App() {
  const [root, setRoot] = useState("");
  const [summary, setSummary] = useState<ScanSummary | null>(null);
  const [error, setError] = useState("");

  async function scan() {
    setError("");
    try {
      setSummary(await invoke<ScanSummary>("scan_library", { root }));
    } catch (e) {
      setSummary(null);
      setError(String(e));
    }
  }

  return (
    <main className="container">
      <h1>assetX</h1>
      <p>P1：扫描一个资产根目录，检查移动、改名、原地修改后评分不丢。</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          scan();
        }}
      >
        <input
          value={root}
          onChange={(e) => setRoot(e.target.value)}
          placeholder="D:\Assets"
        />
        <button type="submit">扫描</button>
      </form>
      {error && <p>{error}</p>}
      {summary && (
        <ul>
          <li>发现 {summary.files_seen} 个文件</li>
          <li>
            新增 {summary.added}、未变化 {summary.unchanged}、移动 {summary.moved}
          </li>
          <li>
            副本 {summary.copied}、原地修改 {summary.edited}、缺失 {summary.missing}
          </li>
        </ul>
      )}
    </main>
  );
}

export default App;
