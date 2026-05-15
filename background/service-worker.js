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
      const roleLabel = isUser ? '我' : 'Monica';
      const timestamp = item.created_at ? formatDate(item.created_at) : '';
      const model = item.data.use_model || item.data.chat_model || '';
      const modelInfo = model ? `<span class="model">${model}</span>` : '';
      // 简单的 Markdown 转 HTML（加粗、引用）
      const content = item.data.content
        .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
        .replace(/^> (.+)$/gm, '<blockquote>$1</blockquote>')
        .replace(/\n/g, '<br>');

      return `
        <div class="message ${roleClass}">
          <div class="header">
            <span class="role">${roleLabel}</span>
            <span class="time">${timestamp}</span>
            ${modelInfo}
          </div>
          <div class="content">${content}</div>
        </div>
      `;
    }).join('');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title}</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: #f5f5f5;
      color: #333;
      line-height: 1.6;
    }
    .container {
      max-width: 800px;
      margin: 0 auto;
      padding: 20px;
    }
    h1 {
      text-align: center;
      margin-bottom: 8px;
      color: #333;
    }
    .meta {
      text-align: center;
      color: #666;
      font-size: 14px;
      margin-bottom: 24px;
    }
    .message {
      background: white;
      border-radius: 12px;
      padding: 16px;
      margin-bottom: 12px;
      box-shadow: 0 1px 3px rgba(0,0,0,0.1);
    }
    .message.user {
      background: #e3f2fd;
      margin-left: 40px;
    }
    .message.assistant {
      background: #f3e5f5;
      margin-right: 40px;
    }
    .header {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: 8px;
      font-size: 13px;
    }
    .role {
      font-weight: 600;
      color: #666;
    }
    .time {
      color: #999;
    }
    .model {
      background: #e8e8e8;
      padding: 2px 8px;
      border-radius: 4px;
      font-size: 11px;
      color: #666;
    }
    .content {
      font-size: 15px;
    }
    blockquote {
      border-left: 3px solid #ddd;
      padding-left: 12px;
      color: #666;
      margin: 8px 0;
    }
    .footer {
      text-align: center;
      color: #999;
      font-size: 12px;
      margin-top: 24px;
    }
  </style>
</head>
<body>
  <div class="container">
    <h1>${title}</h1>
    <div class="meta">创建时间: ${formatDate(conversation.created_at)}</div>
    ${messagesHtml}
    <div class="footer">导出时间: ${new Date().toLocaleString('zh-CN')}</div>
  </div>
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
