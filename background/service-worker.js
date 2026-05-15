// Monica API 配置
const MONICA_API = {
  BASE_URL: 'https://api.monica.im',
  ENDPOINTS: {
    CHAT_DETAIL: '/api/custom_bot/get_chat_item_list_v2'
  },
  HEADERS: {
    'accept': '*/*',
    'accept-language': 'zh-CN,zh;q=0.9,en-US;q=0.8,en;q=0.7',
    'cache-control': 'no-cache',
    'content-type': 'application/json',
    'pragma': 'no-cache',
    'sec-ch-ua': '"Chromium";v="148", "Google Chrome";v="148", "Not/A)Brand";v="99"',
    'sec-ch-ua-mobile': '?0',
    'sec-ch-ua-platform': '"macOS"',
    'sec-fetch-dest': 'empty',
    'sec-fetch-mode': 'cors',
    'sec-fetch-site': 'same-site',
    'x-client-id': 'da8c8408-22b1-4066-8c0b-4a5a9fef92c1',
    'x-client-locale': 'zh_CN',
    'x-client-type': 'web',
    'x-client-version': '5.4.3',
    'x-from-channel': 'NA',
    'x-product-name': 'Monica',
    'x-time-zone': 'Asia/Shanghai;-480'
  }
};

// 监听来自 popup 的消息
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'getCurrentTabInfo') {
    getCurrentTabInfo().then(sendResponse);
    return true;
  }

  if (message.action === 'exportChats') {
    exportChats(message.conversationId, message.formats, sender.tab?.id)
      .then(sendResponse)
      .catch(error => {
        console.error('Export error:', error);
        sendResponse({ success: false, error: error.message });
      });
    return true;
  }
});

// 获取当前标签页信息
async function getCurrentTabInfo() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    if (!tab || !tab.url) {
      return { isMonicaChat: false };
    }

    const url = new URL(tab.url);

    if (url.hostname.includes('monica.im') && url.pathname.includes('/chat/')) {
      const convId = url.searchParams.get('convId');

      if (convId) {
        const decodedConvId = decodeURIComponent(convId);
        return { isMonicaChat: true, conversationId: decodedConvId };
      }
    }

    return { isMonicaChat: false };
  } catch (error) {
    console.error('Get tab info error:', error);
    return { isMonicaChat: false };
  }
}

// 导出聊天记录
async function exportChats(conversationId, formats, tabId) {
  console.log('Starting export for conversation:', conversationId);

  const sendProgress = (percent, text) => {
    if (tabId) {
      chrome.tabs.sendMessage(tabId, { action: 'progress', percent, text });
    }
  };

  try {
    sendProgress(20, '正在请求 Monica API...');

    const chatDetail = await fetchChatDetail(conversationId);

    if (!chatDetail) {
      throw new Error('获取聊天详情失败');
    }

    sendProgress(60, '正在解析数据...');

    sendProgress(75, '正在生成导出文件...');
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');

    // 生成文件名：标题 + 年月日
    const title = chatDetail.conversation?.title || '聊天记录';
    const dateStr = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
    const safeTitle = title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 50);

    if (formats.includes('json')) {
      const jsonContent = toJSON(chatDetail);
      await downloadFile(`${safeTitle}_${dateStr}.json`, jsonContent, 'application/json');
    }

    if (formats.includes('markdown')) {
      const mdContent = toMarkdown(chatDetail);
      await downloadFile(`${safeTitle}_${dateStr}.md`, mdContent, 'text/markdown');
    }

    if (formats.includes('html')) {
      const htmlContent = toHTML(chatDetail);
      await downloadFile(`${safeTitle}_${dateStr}.html`, htmlContent, 'text/html');
    }

    sendProgress(100, '导出完成！');

    return { success: true, count: 1 };
  } catch (error) {
    console.error('Export failed:', error);
    throw error;
  }
}

// 获取聊天详情
async function fetchChatDetail(conversationId) {
  const apiUrl = `${MONICA_API.BASE_URL}${MONICA_API.ENDPOINTS.CHAT_DETAIL}`;
  const requestBody = {
    limit: 100,
    conversation_id: conversationId
  };

  console.log('Fetching chat detail:', { url: apiUrl, body: requestBody });

  const response = await fetch(apiUrl, {
    method: 'POST',
    headers: MONICA_API.HEADERS,
    body: JSON.stringify(requestBody),
    credentials: 'include'
  });

  console.log('API response status:', response.status);

  if (!response.ok) {
    const errorText = await response.text();
    console.error('API error response:', errorText);
    throw new Error(`API 请求失败: ${response.status} ${response.statusText}`);
  }

  const data = await response.json();
  console.log('API response data:', data);

  if (data.code !== 0) {
    throw new Error(`API 错误: ${data.msg || '未知错误'}`);
  }

  return data.data;
}

// 转换为 JSON 格式
function toJSON(chatData) {
  const conversation = chatData.conversation || {};
  const items = chatData.chat_item_list?.item_list || [];

  const exportData = {
    exportDate: new Date().toISOString(),
    conversation: {
      id: conversation.conversation_id,
      title: conversation.title || 'Untitled',
      createdAt: conversation.created_at,
      updatedAt: conversation.updated_at
    },
    messages: items
      .filter(item => item.data?.content)
      .reverse() // 反转顺序，最早的在前
      .map(item => ({
        id: item.item_id,
        role: item.item_type === 'question' ? 'user' : 'assistant',
        content: item.data.content,
        timestamp: item.created_at,
        model: item.data.use_model || item.data.chat_model || ''
      }))
  };

  return JSON.stringify(exportData, null, 2);
}

// 转换为 Markdown 格式
function toMarkdown(chatData) {
  const conversation = chatData.conversation || {};
  const items = chatData.chat_item_list?.item_list || [];

  let markdown = '# Monica 聊天记录\n\n';
  markdown += `**${conversation.title || 'Untitled'}**\n\n`;

  if (conversation.created_at) {
    markdown += `创建时间: ${formatDate(conversation.created_at)}\n\n`;
  }

  markdown += '---\n\n';

  items
    .filter(item => item.data?.content)
    .reverse() // 反转顺序，最早的在前
    .forEach(item => {
      const roleLabel = item.item_type === 'question' ? '**我**' : '**Monica**';
      const timestamp = item.created_at ? ` (${formatDate(item.created_at)})` : '';

      markdown += `### ${roleLabel}${timestamp}\n\n`;
      markdown += `${item.data.content}\n\n`;
    });

  return markdown;
}

function formatDate(dateString) {
  if (!dateString) return '';
  return new Date(dateString).toLocaleString('zh-CN');
}

function escapeHtml(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// 转换为 HTML 格式
function toHTML(chatData) {
  const conversation = chatData.conversation || {};
  const items = chatData.chat_item_list?.item_list || [];
  const title = conversation.title || 'Monica 聊天记录';

  const messagesHtml = items
    .filter(item => item.data?.content)
    .reverse()
    .map(item => {
      const isUser = item.item_type === 'question';
      const roleClass = isUser ? 'user' : 'assistant';
      const roleLabel = isUser ? 'YOU' : 'MONICA';
      const timestamp = item.created_at ? formatDate(item.created_at) : '';
      const model = item.data.use_model || item.data.chat_model || '';
      const modelInfo = model ? `<span class="model">${model}</span>` : '';
      const rawMarkdown = escapeHtml(item.data.content);
      const avatar = isUser
        ? '<div class="avatar avatar-user">Y</div>'
        : '<div class="avatar avatar-monica">M</div>';

      return `
        <article class="message ${roleClass}">
          <div class="message-header">
            ${avatar}
            <div class="message-meta">
              <span class="role">${roleLabel}</span>
              ${modelInfo}
            </div>
            <time class="time">${timestamp}</time>
          </div>
          <div class="message-body" data-markdown="${rawMarkdown}"></div>
        </article>
      `;
    }).join('');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Source+Serif+4:ital,opsz,wght@0,8..60,300;0,8..60,400;0,8..60,500;0,8..60,600;1,8..60,400&family=IBM+Plex+Mono:wght@400;500&family=Noto+Sans+SC:wght@300;400;500;600&display=swap" rel="stylesheet">
  <style>
    :root {
      --bg-page: #faf9f7;
      --bg-card: #ffffff;
      --bg-code: #f5f3f0;
      --bg-subtle: #f0eeeb;
      --text-primary: #2c2c2c;
      --text-secondary: #6b6b6b;
      --text-muted: #999999;
      --accent-warm: #c47a5a;
      --accent-sage: #7a9e7e;
      --accent-slate: #6b7b8d;
      --border-light: #e8e6e3;
      --border-medium: #d4d1cc;
      --shadow-sm: 0 1px 3px rgba(0, 0, 0, 0.04);
      --shadow-md: 0 4px 16px rgba(0, 0, 0, 0.06);
      --radius-sm: 6px;
      --radius-md: 10px;
      --radius-lg: 14px;
      --font-serif: 'Source Serif 4', 'Noto Serif SC', Georgia, serif;
      --font-sans: 'Noto Sans SC', -apple-system, BlinkMacSystemFont, sans-serif;
      --font-mono: 'IBM Plex Mono', 'SF Mono', Consolas, monospace;
    }

    * { margin: 0; padding: 0; box-sizing: border-box; }

    html {
      font-size: 16px;
      scroll-behavior: smooth;
    }

    body {
      font-family: var(--font-sans);
      background: var(--bg-page);
      color: var(--text-primary);
      line-height: 1.8;
      min-height: 100vh;
      -webkit-font-smoothing: antialiased;
      -moz-osx-font-smoothing: grayscale;
    }

    .container {
      max-width: 720px;
      margin: 0 auto;
      padding: 60px 24px 80px;
    }

    /* Header */
    .doc-header {
      text-align: center;
      padding-bottom: 40px;
      margin-bottom: 48px;
      border-bottom: 1px solid var(--border-light);
      position: relative;
    }

    .doc-title {
      font-family: var(--font-serif);
      font-size: 2.25rem;
      font-weight: 500;
      letter-spacing: -0.01em;
      line-height: 1.35;
      margin-bottom: 20px;
      color: var(--text-primary);
    }

    .doc-meta {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 24px;
      font-size: 0.8125rem;
      color: var(--text-muted);
      font-family: var(--font-mono);
    }

    .doc-meta span {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .doc-meta svg {
      width: 14px;
      height: 14px;
      opacity: 0.4;
    }

    /* Messages */
    .message {
      margin-bottom: 36px;
      position: relative;
    }

    .message-header {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 10px;
    }

    .avatar {
      width: 32px;
      height: 32px;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: 600;
      font-size: 0.75rem;
      flex-shrink: 0;
    }

    .avatar-user {
      background: var(--accent-sage);
      color: white;
    }

    .avatar-monica {
      background: var(--accent-slate);
      color: white;
    }

    .message-meta {
      flex: 1;
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .role {
      font-weight: 600;
      font-size: 0.75rem;
      letter-spacing: 0.06em;
      text-transform: uppercase;
    }

    .message.user .role { color: var(--accent-sage); }
    .message.assistant .role { color: var(--accent-slate); }

    .model {
      font-family: var(--font-mono);
      font-size: 0.625rem;
      padding: 2px 6px;
      border-radius: 3px;
      background: var(--bg-subtle);
      color: var(--text-muted);
    }

    .time {
      font-family: var(--font-mono);
      font-size: 0.6875rem;
      color: var(--text-muted);
      margin-left: auto;
    }

    .message-body {
      padding-left: 42px;
      font-size: 0.9375rem;
      color: var(--text-primary);
      line-height: 1.85;
    }

    /* Message hover effect */
    .message {
      padding: 16px;
      border-radius: var(--radius-md);
      transition: background 0.2s ease;
    }

    .message:hover {
      background: var(--bg-card);
      box-shadow: var(--shadow-sm);
    }

    /* Typography */
    .message-body h1, .message-body h2, .message-body h3, .message-body h4 {
      font-family: var(--font-serif);
      font-weight: 600;
      margin: 1.5em 0 0.5em;
      color: var(--text-primary);
    }

    .message-body h1 { font-size: 1.625rem; }
    .message-body h2 { font-size: 1.3125rem; }
    .message-body h3 { font-size: 1.0625rem; }
    .message-body h4 { font-size: 0.9375rem; }

    .message-body p {
      margin-bottom: 0.75em;
    }

    .message-body p:last-child {
      margin-bottom: 0;
    }

    .message-body strong {
      font-weight: 600;
      color: var(--text-primary);
    }

    .message-body em {
      font-style: italic;
      color: var(--text-secondary);
    }

    .message-body del {
      text-decoration: line-through;
      color: var(--text-muted);
    }

    .message-body a {
      color: var(--accent-warm);
      text-decoration: none;
      border-bottom: 1px solid transparent;
      transition: border-color 0.2s ease;
    }

    .message-body a:hover {
      border-bottom-color: var(--accent-warm);
    }

    .message-body img {
      max-width: 100%;
      border-radius: var(--radius-md);
      margin: 16px 0;
      box-shadow: var(--shadow-md);
    }

    .message-body hr {
      border: none;
      height: 1px;
      background: var(--border-light);
      margin: 32px 0;
    }

    /* Code */
    .message-body code {
      font-family: var(--font-mono);
      font-size: 0.85em;
      padding: 2px 6px;
      background: var(--bg-subtle);
      border-radius: 4px;
      color: var(--accent-warm);
    }

    .message-body pre {
      background: var(--bg-card);
      border: 1px solid var(--border-light);
      border-radius: var(--radius-md);
      padding: 20px;
      margin: 16px 0;
      overflow-x: auto;
      position: relative;
      box-shadow: var(--shadow-sm);
    }

    .message-body pre::before {
      content: '';
      position: absolute;
      top: 12px;
      left: 12px;
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: #ff5f56;
      box-shadow: 16px 0 0 #ffbd2e, 32px 0 0 #27c93f;
    }

    .message-body pre code {
      background: none;
      padding: 0;
      color: var(--text-primary);
      font-size: 0.8125rem;
      line-height: 1.7;
    }

    /* Blockquote */
    .message-body blockquote {
      border-left: 2px solid var(--accent-sage);
      margin: 16px 0;
      padding: 12px 20px;
      background: rgba(122, 158, 126, 0.06);
      border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
      color: var(--text-secondary);
      font-style: italic;
    }

    /* Lists */
    .message-body ul, .message-body ol {
      margin: 12px 0;
      padding-left: 24px;
    }

    .message-body li {
      margin: 6px 0;
      padding-left: 8px;
    }

    .message-body li::marker {
      color: var(--text-muted);
    }

    /* Table */
    .message-body table {
      width: 100%;
      border-collapse: collapse;
      margin: 16px 0;
      font-size: 0.875rem;
      border: 1px solid var(--border-medium);
      border-radius: var(--radius-md);
      overflow: hidden;
    }

    .message-body th {
      text-align: left;
      padding: 12px 16px;
      background: var(--bg-subtle);
      border: 1px solid var(--border-medium);
      font-weight: 600;
      font-size: 0.75rem;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--text-secondary);
    }

    .message-body td {
      padding: 12px 16px;
      border: 1px solid var(--border-medium);
      vertical-align: top;
    }

    .message-body tr:last-child td {
      border-bottom: none;
    }

    .message-body tr:hover td {
      background: rgba(0, 0, 0, 0.01);
    }

    /* Footer */
    .doc-footer {
      margin-top: 64px;
      padding-top: 24px;
      border-top: 1px solid var(--border-light);
      text-align: center;
    }

    .doc-footer p {
      font-family: var(--font-mono);
      font-size: 0.6875rem;
      color: var(--text-muted);
      letter-spacing: 0.04em;
    }

    /* Selection */
    ::selection {
      background: rgba(196, 122, 90, 0.2);
      color: var(--text-primary);
    }

    /* Print styles */
    @media print {
      body {
        background: white;
      }

      .message:hover {
        background: transparent;
        box-shadow: none;
      }
    }
  </style>
</head>
<body>
  <main class="container">
    <header class="doc-header">
      <h1 class="doc-title">${title}</h1>
      <div class="doc-meta">
        <span>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
            <line x1="16" y1="2" x2="16" y2="6"></line>
            <line x1="8" y1="2" x2="8" y2="6"></line>
            <line x1="3" y1="10" x2="21" y2="10"></line>
          </svg>
          ${formatDate(conversation.created_at)}
        </span>
        <span>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
          </svg>
          ${items.filter(i => i.data?.content).length} messages
        </span>
      </div>
    </header>

    <section class="messages">
      ${messagesHtml}
    </section>

    <footer class="doc-footer">
      <p>EXPORTED ON ${new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }).toUpperCase()}</p>
    </footer>
  </main>
  <script src="https://cdn.jsdelivr.net/npm/marked/marked.min.js"></script>
  <script>
    marked.setOptions({ breaks: false, gfm: true });
    document.querySelectorAll('[data-markdown]').forEach(el => {
      el.innerHTML = marked.parse(el.dataset.markdown);
    });
  </script>
</body>
</html>`;
}

// 下载文件
async function downloadFile(filename, content, mimeType) {
  // 使用 data URI 代替 Blob
  const base64 = btoa(unescape(encodeURIComponent(content)));
  const dataUrl = `data:${mimeType};base64,${base64}`;

  await chrome.downloads.download({
    url: dataUrl,
    filename
  });
}
