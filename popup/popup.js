document.addEventListener('DOMContentLoaded', async () => {
  const exportBtn = document.getElementById('exportBtn');
  const conversationIdInput = document.getElementById('conversationId');
  const exportJson = document.getElementById('exportJson');
  const exportMarkdown = document.getElementById('exportMarkdown');
  const exportHtml = document.getElementById('exportHtml');
  const progressSection = document.getElementById('progressSection');
  const progressFill = document.getElementById('progressFill');
  const progressText = document.getElementById('progressText');
  const resultSection = document.getElementById('resultSection');
  const resultText = document.getElementById('resultText');
  const errorSection = document.getElementById('errorSection');
  const errorText = document.getElementById('errorText');
  const hintSection = document.getElementById('hintSection');

  // 页面加载时自动获取当前标签页的 conversation_id
  await initCurrentTabInfo();

  // 导出按钮点击事件
  exportBtn.addEventListener('click', startExport);

  async function initCurrentTabInfo() {
    try {
      const response = await chrome.runtime.sendMessage({ action: 'getCurrentTabInfo' });

      if (response.isMonicaChat && response.conversationId) {
        // 在聊天页面，自动填充 ID
        conversationIdInput.value = response.conversationId;
        hintSection.classList.add('hidden');
        exportBtn.disabled = false;
      } else {
        // 不在聊天页面，显示提示
        hintSection.classList.remove('hidden');
        exportBtn.disabled = true;
      }
    } catch (error) {
      console.error('Get tab info failed:', error);
      hintSection.classList.remove('hidden');
    }
  }

  async function startExport() {
    const conversationId = conversationIdInput.value.trim();
    if (!conversationId) {
      showError('请输入 Conversation ID');
      return;
    }

    const formats = [];
    if (exportJson.checked) formats.push('json');
    if (exportMarkdown.checked) formats.push('markdown');
    if (exportHtml.checked) formats.push('html');

    if (formats.length === 0) {
      showError('请至少选择一种导出格式');
      return;
    }

    exportBtn.disabled = true;
    hideResult();
    hideError();
    showProgress(0, '正在导出...');

    try {
      const response = await chrome.runtime.sendMessage({
        action: 'exportChats',
        conversationId,
        formats
      });

      if (response.success) {
        showProgress(100, '导出完成！');
        setTimeout(() => {
          hideProgress();
          showResult('导出成功！');
        }, 500);
      } else {
        throw new Error(response.error || '导出失败');
      }
    } catch (error) {
      hideProgress();
      showError(error.message || '导出过程中发生错误');
    } finally {
      exportBtn.disabled = false;
    }
  }

  function showProgress(percent, text) {
    progressSection.classList.remove('hidden');
    progressFill.style.width = `${percent}%`;
    progressText.textContent = text;
  }

  function hideProgress() {
    progressSection.classList.add('hidden');
    progressFill.style.width = '0%';
  }

  function showResult(text) {
    resultSection.classList.remove('hidden');
    resultText.textContent = text;
  }

  function hideResult() {
    resultSection.classList.add('hidden');
  }

  function showError(text) {
    errorSection.classList.remove('hidden');
    errorText.textContent = text;
  }

  function hideError() {
    errorSection.classList.add('hidden');
  }

  // 监听来自 background 的进度更新
  chrome.runtime.onMessage.addListener((message) => {
    if (message.action === 'progress') {
      showProgress(message.percent, message.text);
    }
  });
});
