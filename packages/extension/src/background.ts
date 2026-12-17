import { runDeepVerifyWithByok, runSafeRewriteWithByok, type AnnotationItem, type ByokConfig, type RewriteOption } from '@verimark/core';

declare const chrome: {
  runtime: {
    onMessage: {
      addListener: (
        cb: (msg: Record<string, unknown>, sender: unknown, sendResponse: (r: unknown) => void) => boolean | void
      ) => void;
    };
  };
  storage: {
    local: {
      get: (keys: string[]) => Promise<Record<string, unknown>>;
    };
  };
};

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === 'VERIMARK_BYOK_VERIFY') {
    chrome.storage.local
      .get(['verimark_byok'])
      .then(async (stored) => {
        const byok = stored.verimark_byok as ByokConfig | undefined;
        if (!byok?.apiKey) {
          sendResponse({ ok: false, error: '未配置 BYOK API Key' });
          return;
        }
        const res = await runDeepVerifyWithByok(
          msg.annotation as AnnotationItem,
          String(msg.context ?? ''),
          byok
        );
        sendResponse({ ok: true, result: res });
      })
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (msg.type === 'VERIMARK_BYOK_REWRITE') {
    chrome.storage.local
      .get(['verimark_byok'])
      .then(async (stored) => {
        const byok = stored.verimark_byok as ByokConfig | undefined;
        if (!byok?.apiKey) {
          sendResponse({ ok: false, error: '未配置 BYOK API Key' });
          return;
        }
        const opt = await runSafeRewriteWithByok(
          msg.annotation as AnnotationItem,
          (msg.strategy as RewriteOption['strategy']) ?? 'downgrade_tone',
          String(msg.context ?? ''),
          byok
        );
        sendResponse({ ok: true, option: opt });
      })
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }
});
