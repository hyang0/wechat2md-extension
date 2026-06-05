/**
 * background.js - Service Worker (Manifest V3)
 * 接收 content script 发来的 Markdown 内容，触发图片下载和 Markdown 文件保存
 */

'use strict';

// 用于跟踪下载状态
const activeJobs = new Map(); // jobId -> { title, markdown, images, downloadedImages, totalImages }

/**
 * 生成带子目录的下载文件名（使用 chrome.downloads 的 filename 参数指定子目录）
 * 例如: "Docker容器推荐6期/images/img_001.jpg"
 */
function getImageFilename(title, imgFilename) {
  // 清理标题中的非法字符作为目录名
  const safeTitle = sanitizeFilename(title);
  return `${safeTitle}/images/${imgFilename}`;
}

/**
 * 清理文件名中的非法字符
 */
function sanitizeFilename(name) {
  return name
    .replace(/[\\/:*?"<>|]/g, '_')  // 替换非法字符
    .replace(/\s+/g, ' ')           // 合并空白
    .trim()
    .substring(0, 200);             // 限制长度
}

/**
 * 生成 Markdown 文件的下载链接
 * 在 Service Worker 中，使用 Data URL 触发下载
 */
function downloadMarkdown(title, markdown) {
  const safeTitle = sanitizeFilename(title);
  const filename = `${safeTitle}/${safeTitle}.md`;

  // 将 Markdown 内容编码为 Data URL
  const base64Content = btoa(unescape(encodeURIComponent(markdown)));
  const dataUrl = `data:text/markdown;charset=utf-8;base64,${base64Content}`;

  return new Promise((resolve, reject) => {
    chrome.downloads.download(
      {
        url: dataUrl,
        filename: filename,
        saveAs: false
      },
      (downloadId) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          resolve(downloadId);
        }
      }
    );
  });
}

/**
 * 下载单张图片
 */
function downloadImage(url, filename) {
  return new Promise((resolve, reject) => {
    chrome.downloads.download(
      {
        url: url,
        filename: filename,
        saveAs: false
      },
      (downloadId) => {
        if (chrome.runtime.lastError) {
          console.warn('[WeChat2MD] 图片下载失败:', url, chrome.runtime.lastError);
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          resolve(downloadId);
        }
      }
    );
  });
}

/**
 * 处理完整的文章转换请求
 * 顺序：先下载所有图片，再下载 Markdown 文件
 */
async function handleArticleConversion(title, markdown, images) {
  const jobId = Date.now().toString(36);
  activeJobs.set(jobId, {
    title,
    markdown,
    images,
    downloadedImages: [],
    totalImages: images.length,
    status: 'downloading'
  });

  console.log(`[WeChat2MD] 开始处理: "${title}", 图片数量: ${images.length}`);

  // 阶段 1：下载所有图片
  const results = [];
  if (images.length > 0) {
    // 使用并发限制逐个下载（避免 Chrome 下载队列的并发限制）
    const CONCURRENCY = 5;
    for (let i = 0; i < images.length; i += CONCURRENCY) {
      const batch = images.slice(i, i + CONCURRENCY);
      const batchResults = await Promise.allSettled(
        batch.map(img =>
          downloadImage(img.url, getImageFilename(title, img.filename))
        )
      );
      results.push(...batchResults);
    }
  }

  // 统计下载结果
  let successCount = 0;
  let failCount = 0;
  results.forEach((result, idx) => {
    if (result.status === 'fulfilled') {
      successCount++;
    } else {
      failCount++;
      console.warn(`[WeChat2MD] 图片 ${idx + 1} 下载失败:`, result.reason);
    }
  });

  const job = activeJobs.get(jobId);
  job.status = 'images_done';
  job.imageResults = { success: successCount, fail: failCount };

  // 阶段 2：下载 Markdown 文件
  try {
    await downloadMarkdown(title, markdown);
    job.status = 'completed';
    job.markdownDownloaded = true;
    console.log(`[WeChat2MD] 完成: "${title}", 图片: ${successCount} 成功 / ${failCount} 失败`);
  } catch (err) {
    job.status = 'markdown_failed';
    console.error('[WeChat2MD] Markdown 文件下载失败:', err);
    throw err;
  }

  return {
    title,
    imagesTotal: images.length,
    imagesSuccess: successCount,
    imagesFail: failCount,
    status: job.status
  };
}

// 监听 content script 的消息
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'CONVERT_ARTICLE') {
    const { title, author, publishTime, url, markdown, images } = message;

    // 异步处理
    handleArticleConversion(title, markdown, images)
      .then(result => {
        sendResponse({ success: true, ...result });
      })
      .catch(err => {
        sendResponse({ success: false, error: err.message });
      });

    return true; // 保持消息通道异步
  }
});

// 监听下载事件，记录进度
chrome.downloads.onChanged.addListener((delta) => {
  if (delta.state && delta.state.current === 'complete') {
    // 下载完成
    console.log('[WeChat2MD] 下载完成:', delta.id);
  } else if (delta.error) {
    // 下载出错
    console.warn('[WeChat2MD] 下载出错:', delta.id, delta.error);
  }
});

// 安装/更新时打印信息
chrome.runtime.onInstalled.addListener(() => {
  console.log('[WeChat2MD] 微信公众号转 Markdown 扩展已安装');
});