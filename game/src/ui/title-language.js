export function applyTitleLanguage(document, uiText) {
  const attributes = [
    ['.home-command', 'aria-label', '主菜单', 'Main Menu'],
    ['.home-primary', 'aria-label', '城市入口', 'City Entrance'],
    ['.home-support', 'aria-label', '指南与收藏', 'Guide and Collections'],
    ['.home-collection', 'aria-label', '指南与照相馆', 'Guide and Photo Studio'],
    ['.home-system', 'aria-label', '系统工具', 'System Controls'],
    ['#mSettings', 'title', '设置', 'Settings'],
    ['#mCredits', 'title', '制作名单', 'Credits'],
    ['#btnTitleExit', 'title', '退出游戏', 'Exit Game'],
    ['#btnTitleMute', 'aria-label', '静音', 'Mute'],
    ['#ovCloseX', 'aria-label', '关闭', 'Close'],
    ['#btnLocate', 'title', '镜头回到当前位置（F）', 'Focus Current Location (F)'],
    ['#miniMap', 'aria-label', '已探明区域简图', 'Map of Explored Areas'],
    ['#sugText', 'placeholder', '例如：这个按钮太小，容易误触……', 'For example: this button is small and easy to hit by accident…'],
  ];
  for (const [selector, attribute, chinese, english] of attributes) {
    document.querySelector(selector)?.setAttribute(attribute, uiText(chinese, english));
  }

  const labels = [
    ['.home-sound-state', '已静音', 'Muted'],
    ['#creditsModelsTitle', '额外感谢', 'Special Thanks'],
    ['.warmup-head', '首用资源准备中', 'Preparing Resources'],
    ['.warmup-reason', '正在准备通用卡框与常见场景', 'Preparing card frames and common scenes'],
    ['.td-tip', '开发者模式专属 · 测试局不写入存档', 'Developer mode only · Test runs are not saved'],
    ['[data-dev-node="battle"]', '遭遇战', 'Encounter'],
    ['[data-dev-node="boss"]', 'BOSS 战', 'Boss Battle'],
    ['[data-dev-node="shop"]', '商店', 'Shop'],
    ['[data-dev-node="event"]', '事件', 'Event'],
    ['[data-dev-node="chest-small"]', '小型物资箱', 'Small Supply Crate'],
    ['[data-dev-node="chest-medium"]', '密封物资箱', 'Sealed Supply Crate'],
    ['[data-dev-node="chest-large"]', '军用保险柜', 'Military Safe'],
    ['[data-dev-node="fire"]', '火堆', 'Campfire'],
    ['[data-dev-node="altar"]', '祭坛', 'Altar'],
    ['.exit-msg', '信号已断开。', 'Signal disconnected.'],
    ['#mBack', '重 新 进 入', 'Reconnect'],
    ['#sugLayer .sug-tip', '只保存在当前浏览器，不会自动发送。保存后请到留言信箱点击「全部导出」或「导出此条」，再把 JSON 交给制作者。', 'Feedback stays in this browser. Use Export All or Export This Entry in the Feedback Inbox to save a JSON file for the developers.'],
    ['#sugLayer label[for="sugText"]', '反馈正文（必填）', 'Feedback (required)'],
    ['#sugLayer label[for="sugSteps"]', '复现步骤（可选）', 'Steps to Reproduce (optional)'],
    ['#sugLayer label[for="sugExpected"]', '期望结果（可选）', 'Expected Result (optional)'],
    ['#sugLayer label[for="sugActual"]', '实际结果（可选）', 'Actual Result (optional)'],
    ['#sugCancelBtn .ui-control-label', '返回', 'Back'],
    ['#sugSaveBtn .ui-control-label', '保存', 'Save'],
  ];
  for (const [selector, chinese, english] of labels) {
    const element = document.querySelector(selector);
    if (!element) continue;
    if (element.childElementCount) replaceDirectText(element, uiText(chinese, english));
    else element.textContent = uiText(chinese, english);
  }
  const devHeading = document.querySelector('.td-head > span');
  if (devHeading?.childElementCount) replaceDirectText(devHeading, uiText('节点测试', 'Node Testing'));
  else if (devHeading) devHeading.textContent = uiText('[[icon:tools]] 节点测试', '[[icon:tools]] Node Testing');
  document.querySelectorAll('#sugLayer .ui-control > .en').forEach(label => {
    label.toggleAttribute('hidden', uiText(false, true));
  });
}

export function replaceDirectText(element, text) {
  const label = Array.from(element?.childNodes ?? []).find(node => node.nodeType === 3 && node.textContent?.trim());
  if (label) label.textContent = ` ${text} `;
}
