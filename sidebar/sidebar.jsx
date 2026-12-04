import React, { useState, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';

// 夸克检索台：需要额外读取 service_ticket
const QUARK_SOUTI_URL_PATTERN = /^https:\/\/vt\.quark\.cn\/blm\/qk-souti-759\/qk-index/;

// 在页面主世界读取 QK_SOUTI_USER_INFO（window 优先，回退 localStorage）
const readQuarkUserInfo = async (tabId) => {
  const [injection] = await chrome.scripting.executeScript({
    target: { tabId },
    world: 'MAIN',
    func: () => {
      let user = window.QK_SOUTI_USER_INFO;
      if (!user) {
        try {
          user = JSON.parse(localStorage.getItem('QK_SOUTI_USER_INFO') || 'null');
        } catch {
          user = null;
        }
      }
      if (!user || !user.isLogin || !user.service_ticket) {
        return { ok: false, error: '请先正常登录' };
      }
      return {
        ok: true,
        data: {
          service_ticket: user.service_ticket,
          utdId: user.utdId,
          kps_wg: user.kps_wg
        }
      };
    }
  });

  return injection?.result;
};

function App() {
  const [currentUrl, setCurrentUrl] = useState('');
  const [cookieString, setCookieString] = useState('');
  const [cookieCount, setCookieCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [ticket, setTicket] = useState(null);
  // 同一 URL 只自动覆盖一次剪贴板
  const autoCopied = useRef(new Set());

  // 读取检索台登录信息，首次进入自动复制
  const loadTicket = async (tabId, url) => {
    setTicket({ loading: true });
    try {
      const result = await readQuarkUserInfo(tabId);
      if (!result || !result.ok) {
        setTicket({ error: result?.error || '未读取到登录信息' });
        return;
      }
      const text = JSON.stringify(result.data, null, 2);
      if (!autoCopied.current.has(url)) {
        try {
          await navigator.clipboard.writeText(text);
          autoCopied.current.add(url);
        } catch {
          // 剪贴板不可用时再手动复制
        }
      }
      setTicket({ data: result.data, text });
    } catch (err) {
      setTicket({ error: err.message });
    }
  };

  // 手动复制票据信息
  const copyTicket = async () => {
    if (!ticket?.text) return;
    try {
      await navigator.clipboard.writeText(ticket.text);
    } catch (err) {
      console.error('复制失败:', err);
    }
  };

  // 获取当前标签页的 Cookie
  const fetchCookies = async () => {
    setLoading(true);
    setError('');
    
    try {
      // 获取当前活动标签页
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      
      if (!tab || !tab.url) {
        setCurrentUrl('');
        setCookieString('');
        setCookieCount(0);
        setLoading(false);
        return;
      }

      setCurrentUrl(tab.url);

      // 检索台页面：额外读取 service_ticket
      if (QUARK_SOUTI_URL_PATTERN.test(tab.url)) {
        loadTicket(tab.id, tab.url);
      } else {
        setTicket(null);
      }

      // 获取该 URL 的所有 Cookie
      const cookies = await chrome.cookies.getAll({ url: tab.url });
      
      if (cookies.length === 0) {
        setCookieString('');
        setCookieCount(0);
      } else {
        // 格式化为 name=value; name2=value2
        const formatted = cookies.map(c => `${c.name}=${c.value}`).join('; ');
        setCookieString(formatted);
        setCookieCount(cookies.length);
      }
    } catch (err) {
      setError('获取 Cookie 失败: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  // 复制到剪贴板
  const copyToClipboard = async () => {
    if (!cookieString) return;
    
    try {
      await navigator.clipboard.writeText(cookieString);
      // 可以添加一个临时提示
      const btn = document.getElementById('copy-btn');
      if (btn) {
        const originalText = btn.textContent;
        btn.textContent = '已复制!';
        setTimeout(() => {
          btn.textContent = originalText;
        }, 1500);
      }
    } catch (err) {
      console.error('复制失败:', err);
    }
  };

  // 组件挂载时获取 Cookie
  useEffect(() => {
    fetchCookies();

    // 监听来自 background 的消息（标签页切换时）
    const messageListener = (message) => {
      if (message.action === 'tabChanged' || message.action === 'tabUpdated') {
        fetchCookies();
      }
    };

    chrome.runtime.onMessage.addListener(messageListener);

    return () => {
      chrome.runtime.onMessage.removeListener(messageListener);
    };
  }, []);

  // 提取域名显示
  const getDisplayUrl = (url) => {
    if (!url) return '';
    try {
      const urlObj = new URL(url);
      return urlObj.hostname;
    } catch {
      return url;
    }
  };

  return (
    <div className="cookie-jar-container h-full flex flex-col bg-base-100">
      {/* 当前站点信息 */}
      <div className="px-4 py-2 bg-base-200">
        <div className="text-xs text-base-content/70">当前站点</div>
        <div className="text-sm font-medium truncate" title={currentUrl}>
          {getDisplayUrl(currentUrl) || '未获取到站点'}
        </div>
      </div>

      {/* Cookie 数量 */}
      <div className="px-4 py-2 flex justify-between items-center border-b border-base-300">
        <span className="text-sm">Cookie 数量: <span className="font-bold">{cookieCount}</span></span>
        <button 
          onClick={fetchCookies}
          className="btn btn-xs btn-ghost"
          disabled={loading}
        >
          {loading ? '加载中...' : '刷新'}
        </button>
      </div>

      {/* 错误提示 */}
      {error && (
        <div className="px-4 py-2 bg-error text-error-content text-sm">
          {error}
        </div>
      )}

      {/* Cookie 内容区域 */}
      <div className="flex-1 overflow-auto p-4 space-y-4">
        {cookieCount === 0 && !loading ? (
          <div className="text-center text-base-content/50 py-8">
            <p>该站点没有 Cookie</p>
            <p className="text-xs mt-2">或需要刷新页面</p>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="relative">
              <textarea
                value={cookieString}
                readOnly
                className="textarea textarea-bordered w-full h-48 text-xs font-mono leading-relaxed"
                placeholder="Cookie 内容将显示在这里..."
              />
            </div>
            
            {cookieString && (
              <button
                id="copy-btn"
                onClick={copyToClipboard}
                className="btn btn-primary btn-sm w-full"
              >
                复制 Cookie
              </button>
            )}
          </div>
        )}

        {/* 检索台票据 */}
        {ticket && (
          <div className="space-y-3">
            {ticket.loading && (
              <div className="text-xs text-base-content/50">读取中...</div>
            )}

            {ticket.error && (
              <div className="text-xs text-warning">{ticket.error}</div>
            )}

            {ticket.data && (
              <>
                <textarea
                  value={ticket.text}
                  readOnly
                  className="textarea textarea-bordered w-full h-28 text-xs font-mono leading-relaxed"
                />
                <button onClick={copyTicket} className="btn btn-sm btn-outline w-full">
                  复制票据信息
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {/* 底部提示 */}
      <div className="px-4 py-2 bg-base-200 text-xs text-base-content/50 text-center">
        切换标签页时自动刷新
      </div>
    </div>
  );
}

// 渲染应用
const container = document.getElementById('root');
const root = createRoot(container);
root.render(<App />);
