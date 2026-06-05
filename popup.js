/**
 * popup.js - 弹窗 UI 逻辑
 * 触发当前页面文章提取，显示转换进度
 */

'use strict';

// DOM 元素
const btnConvert = document.getElementById('btn-convert');
const btnOpenConvert = document.getElementById('btn-open-and-convert');
const urlInput = document.getElementById('url-input');
const statusArea = document.getElementById('status-area');
const progressBar = document.getElementById('progress-bar');
const progressBarInner = progressBar.querySelector('.progress-bar-inner');

/**
 * 更新状态区域
 */
function setStatus(type, message) {
  statusArea.className = 'status-area ' + type;
  statusArea.innerHTML = message;
}

/**
 * 更新进度条
 */
function setProgress(percent) {
  progressBar.style.display = 'block';
  progressBarInner.style.width = Math.min(100, Math.max(0, percent)) + '%';
}

/**
 * 隐藏进度条
 */
function hideProgress() {
  progressBar.style.display = 'none';
  progressBarInner.style.width = '0%';
}

/**
 * 触发当前页面（公众号文章）的转换
 */
async function convertCurrentPage() {
  btnConvert.disabled = true;
  btnConvert.textContent = '转换中...';
  setStatus('info', '正在提取文章内容...');
  setProgress(10);
  hideProgress();

  try {
    // 获取当前活动 tab
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    if (!tab) {
      throw new Error('无法获取当前标签页');
    }

    const url = tab.url || '';
    if (!url.includes('mp.weixin.qq.com')) {
      setStatus('error', '当前页面不是微信公众号文章<br>请先打开一篇公众号文章');
      btnConvert.disabled = false;
      btnConvert.textContent = '转换当前文章为 Markdown';
      return;
    }

    setProgress(20);

    // 向 content script 发送消息
    const response = await chrome.tabs.sendMessage(tab.id, { type: 'EXTRACT_ARTICLE' });

    if (!response || !response.success) {
      throw new Error(response?.error || '提取文章失败');
    }

    const { title, imageCount } = response;
    setStatus('info', `文章提取完成！<br><b>标题：</b>${title}<br><b>图片：</b>${imageCount} 张<br>正在下载文件，请查看浏览器下载栏...`);
    setProgress(100);

    setTimeout(() => {
      btnConvert.disabled = false;
      btnConvert.textContent = '转换当前文章为 Markdown';
      hideProgress();
    }, 3000);

  } catch (err) {
    console.error('[WeChat2MD] 转换失败:', err);
    setStatus('error', `转换失败：${err.message}<br>请确保当前标签页为公众号文章且已完全加载`);
    btnConvert.disabled = false;
    btnConvert.textContent = '转换当前文章为 Markdown';
    hideProgress();
  }
}

/**
 * 检测 URL 是否为微信公众号文章链接
 */
function isWeChatArticle(url) {
  return /^https?:\/\/mp\.weixin\.qq\.com\/s\//.test(url);
}

/**
 * 打开链接并触发转换
 * 流程：打开新 tab → 等待内容脚本注入 → 发送转换指令
 */
async function openAndConvert() {
  const url = urlInput.value.trim();
  if (!url) {
    setStatus('error', '请先粘贴公众号文章链接');
    return;
  }

  if (!isWeChatArticle(url)) {
    setStatus('error', '请输入有效的微信公众号文章链接（mp.weixin.qq.com/s/...）');
    return;
  }

  btnOpenConvert.disabled = true;
  btnOpenConvert.textContent = '打开中...';
  setStatus('info', '正在打开文章页面...');
  setProgress(10);

  try {
    // 创建新标签页打开文章
    const newTab = await chrome.tabs.create({ url: url, active: false });

    // 等待页面加载完成
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('页面加载超时')), 30000);

      function listener(tabId, changeInfo, tab) {
        if (tabId === newTab.id && changeInfo.status === 'complete') {
          clearTimeout(timeout);
          chrome.tabs.onUpdated.removeListener(listener);
          resolve();
        }
      }

      chrome.tabs.onUpdated.addListener(listener);
    });

    setProgress(30);
    setStatus('info', '页面加载完成，正在提取文章...');

    // 等待一小段时间让 content script 初始化
    await new Promise(r => setTimeout(r, 500));

    setProgress(40);

    // 发送提取指令
    const response = await chrome.tabs.sendMessage(newTab.id, { type: 'EXTRACT_ARTICLE' });

    if (!response || !response.success) {
      // 关闭失败的标签页
      await chrome.tabs.remove(newTab.id);
      throw new Error(response?.error || '提取文章失败');
    }

    const { title, imageCount } = response;
    setProgress(100);
    setStatus('success', `转换成功！<br><b>标题：</b>${title}<br><b>图片：</b>${imageCount} 张<br>文件正在下载，请查看浏览器下载通知`);

    // 关闭打开的标签页（可选，用户可能想看文章）
    // await chrome.tabs.remove(newTab.id);

    setTimeout(() => {
      btnOpenConvert.disabled = false;
      btnOpenConvert.textContent = '打开链接并转换';
      hideProgress();
    }, 3000);

  } catch (err) {
    console.error('[WeChat2MD] 打开并转换失败:', err);
    setStatus('error', `转换失败：${err.message}`);
    btnOpenConvert.disabled = false;
    btnOpenConvert.textContent = '打开链接并转换';
    hideProgress();
  }
}

// 绑定事件
btnConvert.addEventListener('click', convertCurrentPage);
btnOpenConvert.addEventListener('click', openAndConvert);

// 在 URL 输入框中回车触发
urlInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    openAndConvert();
  }
});

// 打开 popup 时自动检查当前页面类型并预填 URL
(async function initPopup() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab && tab.url && isWeChatArticle(tab.url)) {
      urlInput.value = tab.url;
      setStatus('info', `检测到公众号文章：<br>${tab.url.substring(0, 60)}...<br>点击上方按钮开始转换`);
    } else {
      setStatus('info', '点击按钮开始转换当前页面<br>或粘贴链接后打开并转换');
    }
  } catch (e) {
    setStatus('info', '点击按钮开始转换当前页面<br>或粘贴链接后打开并转换');
  }
})();