declare const chrome: {
  tabs: {
    query: (q: Record<string, unknown>) => Promise<Array<{ id?: number }>>;
    sendMessage: (tabId: number, msg: Record<string, unknown>) => Promise<Record<string, unknown>>;
  };
  scripting: {
    executeScript: (opts: { target: { tabId: number }; files: string[] }) => Promise<unknown>;
  };
};

const statusEl = document.getElementById('status')!;

document.getElementById('btnRun')?.addEventListener('click', async () => {
  statusEl.textContent = '正在注入并执行实时标注...';
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) return;
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
    const mode = (document.getElementById('mode') as HTMLSelectElement).value;
    const profileId = (document.getElementById('profile') as HTMLSelectElement).value;
    const res = await chrome.tabs.sendMessage(tab.id, { type: 'VERIMARK_RUN', mode, profileId });
    const verdictText =
      res.verdict === 'PASS' ? '通过' : res.verdict === 'FAIL' ? '发现严重问题' : '建议人工复核';
    statusEl.textContent = res.ok
      ? `已完成：${verdictText}（共 ${String(res.total)} 条批注）`
      : `执行失败：${String(res.error)}`;
  } catch (err) {
    statusEl.textContent = `无法注入此页面：${err instanceof Error ? err.message : String(err)}`;
  }
});

document.getElementById('btnClear')?.addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  try {
    await chrome.tabs.sendMessage(tab.id, { type: 'VERIMARK_CLEAR' });
    statusEl.textContent = '已清除当前页面标注。';
  } catch {
    statusEl.textContent = '当前页面未开启标注。';
  }
});
