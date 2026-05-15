// 将聊天数据转换为 JSON 格式
export function toJSON(chatDetails) {
  const exportData = {
    exportDate: new Date().toISOString(),
    totalCount: chatDetails.length,
    chats: chatDetails.map(chat => {
      const conversation = chat.conversation || {};
      const items = chat.chat_item_list?.item_list || [];

      return {
        id: conversation.conversation_id,
        title: conversation.title || 'Untitled',
        createdAt: conversation.created_at,
        updatedAt: conversation.updated_at,
        messages: items
          .filter(item => item.data?.content) // 过滤空消息
          .map(item => ({
            id: item.item_id,
            role: item.item_type === 'question' ? 'user' : 'assistant',
            content: item.data.content,
            timestamp: item.created_at,
            model: item.data.use_model || item.data.chat_model || ''
          }))
      };
    })
  };

  return JSON.stringify(exportData, null, 2);
}

// 将聊天数据转换为 Markdown 格式
export function toMarkdown(chatDetails) {
  let markdown = '# Monica 聊天记录导出\n\n';
  markdown += `导出时间: ${new Date().toLocaleString('zh-CN')}\n\n`;
  markdown += `共 ${chatDetails.length} 条聊天记录\n\n---\n\n`;

  chatDetails.forEach((chat, index) => {
    const conversation = chat.conversation || {};
    const items = chat.chat_item_list?.item_list || [];

    markdown += `## ${conversation.title || `聊天 ${index + 1}`}\n\n`;

    if (conversation.created_at) {
      markdown += `创建时间: ${formatDate(conversation.created_at)}\n\n`;
    }

    items
      .filter(item => item.data?.content)
      .forEach(item => {
        const roleLabel = item.item_type === 'question' ? '**我**' : '**Monica**';
        const timestamp = item.created_at ? ` (${formatDate(item.created_at)})` : '';
        const model = item.data.use_model || item.data.chat_model;

        markdown += `### ${roleLabel}${timestamp}\n\n`;
        markdown += `${item.data.content}\n\n`;

        if (model) {
          markdown += `> 模型: ${model}\n\n`;
        }
      });

    markdown += '---\n\n';
  });

  return markdown;
}

// 辅助函数：格式化日期
export function formatDate(dateString) {
  if (!dateString) return '';
  return new Date(dateString).toLocaleString('zh-CN');
}
