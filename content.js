/**
 * content.js - 注入到微信公众号文章页面，提取内容并转为 Markdown
 * 注入时机：document_idle，matches: https://mp.weixin.qq.com/*
 */

(function () {
  'use strict';

  /**
   * 解码 HTML 实体
   */
  function decodeHtmlEntities(text) {
    if (!text) return '';
    const doc = new DOMParser().parseFromString(text, 'text/html');
    let decoded = doc.documentElement.textContent;
    // 手动处理 &nbsp; 等 DOMParser 可能未处理的实体
    decoded = decoded
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'")
      .replace(/&mdash;/gi, '—')
      .replace(/&ndash;/gi, '–')
      .replace(/&hellip;/gi, '…')
      .replace(/&ldquo;/gi, '"')
      .replace(/&rdquo;/gi, '"')
      .replace(/&lsquo;/gi, "'")
      .replace(/&rsquo;/gi, "'")
      .replace(/&middot;/gi, '·')
      .replace(/&bull;/gi, '•')
      .replace(/&copy;/gi, '©')
      .replace(/&reg;/gi, '®')
      .replace(/&times;/gi, '×')
      .replace(/&divide;/gi, '÷');
    return decoded;
  }

  /**
   * 清理文本：去除多余空白、解码实体
   */
  function cleanText(text) {
    if (!text) return '';
    return decodeHtmlEntities(text).replace(/\s+/g, ' ').trim();
  }

  /**
   * 从 data-src URL 中提取图片扩展名
   * 优先从 URL 的 wx_fmt 参数获取，其次从 URL 路径扩展名获取
   */
  function getImageExt(url) {
    if (!url) return 'jpg';
    // 从 wx_fmt 参数获取
    const fmtMatch = url.match(/[?&]wx_fmt=(\w+)/);
    if (fmtMatch) {
      const fmt = fmtMatch[1].toLowerCase();
      if (fmt === 'jpeg') return 'jpg';
      return fmt;
    }
    // 从 data-type 属性获取（img 标签上的 data-type）
    // 这个在调用处处理，这里只处理 URL
    const extMatch = url.match(/\.(\w+)(?:\?|$)/);
    if (extMatch) {
      const ext = extMatch[1].toLowerCase();
      if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp'].includes(ext)) {
        return ext === 'jpeg' ? 'jpg' : ext;
      }
    }
    return 'jpg';
  }

  /**
   * 提取文章标题
   */
  function extractTitle() {
    // 优先从 og:title meta 获取
    const ogTitle = document.querySelector('meta[property="og:title"]');
    if (ogTitle && ogTitle.content) {
      return cleanText(ogTitle.content);
    }
    // 备选：从页面 h1/h2 获取
    const h1 = document.querySelector('#js_content h1, #js_content h2, .rich_media_title');
    if (h1 && h1.textContent) {
      return cleanText(h1.textContent);
    }
    return '未命名文章';
  }

  /**
   * 提取作者
   */
  function extractAuthor() {
    const metaAuthor = document.querySelector('meta[name="author"]');
    if (metaAuthor && metaAuthor.content) {
      return cleanText(metaAuthor.content).replace(/&nbsp;/gi, ' ');
    }
    const ogAuthor = document.querySelector('meta[property="og:article:author"]');
    if (ogAuthor && ogAuthor.content) {
      return cleanText(ogAuthor.content).replace(/&nbsp;/gi, ' ');
    }
    const authorEl = document.querySelector('#js_name, .rich_media_meta_text, .account_nickname_inner');
    if (authorEl && authorEl.textContent) {
      return cleanText(authorEl.textContent);
    }
    return '';
  }

  /**
   * 提取发布时间
   */
  function extractPublishTime() {
    // 从 meta 获取
    const metaTime = document.querySelector('meta[property="og:article:published_time"]');
    if (metaTime && metaTime.content) {
      return metaTime.content;
    }
    // 从页面元素获取
    const timeEl = document.querySelector('#publish_time, .rich_media_meta_text, .s-p-2');
    if (timeEl && timeEl.textContent) {
      const text = cleanText(timeEl.textContent);
      // 尝试提取日期
      const dateMatch = text.match(/(\d{4})[.\-/年](\d{1,2})[.\-/月](\d{1,2})/);
      if (dateMatch) {
        return `${dateMatch[1]}-${dateMatch[2].padStart(2, '0')}-${dateMatch[3].padStart(2, '0')}`;
      }
      return text;
    }
    return '';
  }

  /**
   * 获取图片的 data-src（真实图片 URL）
   */
  function getImageDataSrc(img) {
    // 微信公众号图片的真实 URL 在 data-src 中
    let src = img.getAttribute('data-src') || img.getAttribute('src') || '';
    // 去除 data: 开头的占位图
    if (src && src.startsWith('data:')) return '';
    return src;
  }

  /**
   * 判断元素是否为"标题类" section（通过字号、加粗等判断）
   * 微信公众号文章常用加粗 + 大字号表示标题
   */
  function isHeadingSection(el) {
    if (!el || el.tagName !== 'SECTION') return false;
    const style = el.getAttribute('style') || '';
    const text = el.textContent.trim();
    // 以数字+顿号/点 开头（如 "1、xxx"、"1. xxx"）
    if (/^\d+[、.]\s*/.test(text)) return true;
    // 包含 font-size 且较大
    if (style.includes('font-size') && !style.includes('font-size:14') && !style.includes('font-size:15') && !style.includes('font-size:16')) {
      // 可能是标题
    }
    // 包含 font-weight:bold 或 <strong>
    if (style.includes('font-weight:bold') || el.querySelector('strong, b')) return true;
    return false;
  }

  /**
   * 获取标题级别（根据样式判断）
   */
  function getHeadingLevel(el) {
    const style = el.getAttribute('style') || '';
    const fontSizeMatch = style.match(/font-size:\s*(\d+)/);
    if (fontSizeMatch) {
      const size = parseInt(fontSizeMatch[1], 10);
      if (size >= 22) return 2;
      if (size >= 18) return 3;
      if (size >= 16) return 4;
    }
    // 默认根据序号判断
    const text = el.textContent.trim();
    if (/^\d+[、.]/.test(text)) return 2;
    return 3;
  }

  /**
   * 处理 <pre><code> 代码块，提取语言和代码内容
   */
  function processCodeBlock(preEl) {
    const lang = preEl.getAttribute('data-lang') || '';
    const codeEl = preEl.querySelector('code') || preEl;
    let codeText = '';
    // 微信公众号代码块中每行在 <code> 内，可能分多个 <code> 或 <span leaf="">
    const codeTags = preEl.querySelectorAll('code');
    if (codeTags.length > 0) {
      codeTags.forEach(code => {
        codeText += extractInlineText(code) + '\n';
      });
    } else {
      codeText = extractInlineText(preEl);
    }
    codeText = codeText.replace(/\n+$/, '').replace(/^\n+/, '');
    return { language: lang, code: codeText };
  }

  /**
   * 从元素中提取纯文本（保留基本结构，用于代码块）
   */
  function extractInlineText(el) {
    let text = '';
    el.childNodes.forEach(node => {
      if (node.nodeType === Node.TEXT_NODE) {
        text += node.textContent;
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        if (node.tagName === 'BR') {
          text += '\n';
        } else if (node.classList && node.classList.contains('code-snippet__line-index')) {
          // 跳过行号
        } else {
          text += extractInlineText(node);
        }
      }
    });
    return text;
  }

  /**
   * 将 #js_content 中的元素转换为 Markdown
   * 返回 { markdown: string, images: [{url, filename, ext}] }
   */
  function convertToMarkdown() {
    const contentEl = document.getElementById('js_content');
    if (!contentEl) {
      throw new Error('未找到文章正文（#js_content），请确认当前页面是微信公众号文章');
    }

    const images = []; // { url, filename, ext, data-type }
    let imageCounter = 0;

    function processElement(el, depth) {
      let md = '';

      if (!el || !el.childNodes) return '';

      // 处理子节点
      const childNodes = Array.from(el.childNodes);

      for (const node of childNodes) {
        if (node.nodeType === Node.TEXT_NODE) {
          const text = node.textContent;
          if (text.trim()) {
            md += text;
          }
        } else if (node.nodeType === Node.ELEMENT_NODE) {
          const tag = node.tagName.toLowerCase();

          // <br> 或 <br/> → 换行
          if (tag === 'br') {
            md += '\n';
            continue;
          }

          // <img> → Markdown 图片
          if (tag === 'img') {
            const dataSrc = getImageDataSrc(node);
            if (dataSrc) {
              imageCounter++;
              const dataType = node.getAttribute('data-type') || '';
              let ext = dataType || getImageExt(dataSrc);
              if (ext === 'jpeg') ext = 'jpg';
              const filename = `img_${String(imageCounter).padStart(3, '0')}.${ext}`;
              images.push({
                url: dataSrc,
                filename: filename,
                ext: ext,
                'data-type': dataType
              });
              md += `![图片${imageCounter}](./images/${filename})`;
            }
            continue;
          }

          // <a> → Markdown 链接
          if (tag === 'a') {
            const href = node.getAttribute('href') || '';
            const linkText = node.textContent.trim();
            if (href && linkText) {
              md += `[${linkText}](${href})`;
            } else if (linkText) {
              md += linkText;
            }
            continue;
          }

          // <strong>, <b> → 加粗
          if (tag === 'strong' || tag === 'b') {
            const text = node.textContent.trim();
            if (text) md += `**${text}**`;
            continue;
          }

          // <em>, <i> → 斜体
          if (tag === 'em' || tag === 'i') {
            const text = node.textContent.trim();
            if (text) md += `*${text}*`;
            continue;
          }

          // <code> (行内) → 行内代码
          if (tag === 'code' && !node.closest('pre')) {
            const text = node.textContent.trim();
            if (text) md += `\`${text}\``;
            continue;
          }

          // <pre> → 代码块
          if (tag === 'pre') {
            const { language, code } = processCodeBlock(node);
            md += '\n```' + (language || '') + '\n';
            md += code + '\n';
            md += '```\n';
            continue;
          }

          // <section> → 根据内容判断
          if (tag === 'section') {
            const sectionMd = processSection(node, depth, images);
            md += sectionMd;
            continue;
          }

          // <span leaf=""> → 文本内容
          if (tag === 'span' && node.hasAttribute('leaf')) {
            const text = cleanText(node.textContent);
            if (text) md += text;
            continue;
          }

          // <p> → 段落
          if (tag === 'p') {
            md += '\n' + processElement(node, depth) + '\n';
            continue;
          }

          // <ul>, <ol> → 列表
          if (tag === 'ul' || tag === 'ol') {
            md += '\n' + processList(node, depth) + '\n';
            continue;
          }

          // <li> → 列表项（在 processList 中处理）
          if (tag === 'li') {
            md += '- ' + processElement(node, depth) + '\n';
            continue;
          }

          // <h1>-<h6> → Markdown 标题
          if (/^h[1-6]$/.test(tag)) {
            const level = parseInt(tag[1], 10);
            const text = cleanText(node.textContent);
            md += '\n' + '#'.repeat(level) + ' ' + text + '\n';
            continue;
          }

          // <hr> → 分隔线
          if (tag === 'hr') {
            md += '\n---\n';
            continue;
          }

          // 其他元素：递归处理
          md += processElement(node, depth);
        }
      }

      return md;
    }

    /**
     * 处理 <section> 标签
     */
    function processSection(sectionEl, depth, images) {
      let md = '';

      // 1. 检查是否为微信公众号代码块 section
      if (sectionEl.classList.contains('code-snippet__fix') || sectionEl.classList.contains('code-snippet__js')) {
        const preEl = sectionEl.querySelector('pre');
        if (preEl) {
          const { language, code } = processCodeBlock(preEl);
          md += '\n```' + (language || '') + '\n';
          md += code + '\n';
          md += '```\n';
          return md;
        }
      }

      // 2. 检查是否包含 img（图片 section）
      const img = sectionEl.querySelector(':scope > img, img');
      if (img && getImageDataSrc(img)) {
        const imgSrc = getImageDataSrc(img);
        if (imgSrc) {
          const exists = images.some(img => img.url === imgSrc);
          if (!exists) {
            imageCounter++;
            const dataType = img.getAttribute('data-type') || '';
            let ext = dataType || getImageExt(imgSrc);
            if (ext === 'jpeg') ext = 'jpg';
            const filename = `img_${String(imageCounter).padStart(3, '0')}.${ext}`;
            images.push({
              url: imgSrc,
              filename: filename,
              ext: ext,
              'data-type': dataType
            });
            md += `![图片${imageCounter}](./images/${filename})\n`;
          }
        }
        return md;
      }

      // 3. 检查是否为标题 section
      if (isHeadingSection(sectionEl)) {
        const text = cleanText(sectionEl.textContent);
        if (text) {
          const level = getHeadingLevel(sectionEl);
          md += '\n' + '#'.repeat(level) + ' ' + text + '\n';
        }
        return md;
      }

      // 4. 检查是否有子 section（嵌套结构）
      const subSections = sectionEl.querySelectorAll(':scope > section');
      if (subSections.length > 0) {
        md += processElement(sectionEl, depth + 1);
        return md;
      }

      // 5. 检查是否包含 <pre> 或 <a> 等需要特殊处理的元素
      const hasSpecialElements = sectionEl.querySelector(':scope > pre, :scope > code, :scope > a, :scope > strong, :scope > em');
      if (hasSpecialElements) {
        md += processElement(sectionEl, depth + 1);
        return md;
      }

      // 6. 普通文本 section
      const text = cleanText(sectionEl.textContent);
      if (text) {
        md += text + '\n';
      } else {
        md += processElement(sectionEl, depth + 1);
      }

      return md;
    }

    /**
     * 处理列表
     */
    function processList(listEl, depth) {
      let md = '';
      const items = listEl.querySelectorAll(':scope > li');
      items.forEach((li, idx) => {
        const prefix = listEl.tagName.toLowerCase() === 'ol' ? `${idx + 1}. ` : '- ';
        md += prefix + processElement(li, depth) + '\n';
      });
      return md;
    }

    // 开始转换
    let markdown = processElement(contentEl, 0);

    // 清理多余空行
    markdown = markdown
      .replace(/\n{3,}/g, '\n\n')
      .replace(/^\n+/, '')
      .replace(/\n+$/, '\n');

    return { markdown, images };
  }

  /**
   * 主函数：提取文章并转换为 Markdown，然后发送给 background
   */
  function extractArticle() {
    try {
      const title = extractTitle();
      const author = extractAuthor();
      const publishTime = extractPublishTime();
      const url = location.href;

      const { markdown, images } = convertToMarkdown();

      // 组装最终 Markdown（头部元数据）
      let finalMarkdown = '---\n';
      finalMarkdown += `title: ${title}\n`;
      if (author) finalMarkdown += `author: ${author}\n`;
      if (publishTime) finalMarkdown += `date: ${publishTime}\n`;
      finalMarkdown += `source: ${url}\n`;
      finalMarkdown += `---\n\n`;
      finalMarkdown += markdown;

      // 发送给 background 处理下载
      chrome.runtime.sendMessage({
        type: 'CONVERT_ARTICLE',
        title: title,
        author: author,
        publishTime: publishTime,
        url: url,
        markdown: finalMarkdown,
        images: images
      }, (response) => {
        if (chrome.runtime.lastError) {
          console.error('[WeChat2MD] 发送消息失败:', chrome.runtime.lastError);
          showStatus('error', '扩展通信失败，请刷新页面后重试');
          return;
        }
        console.log('[WeChat2MD] 文章已发送给 background 处理:', response);
      });

      return { success: true, title, imageCount: images.length };
    } catch (err) {
      console.error('[WeChat2MD] 提取文章失败:', err);
      showStatus('error', err.message);
      return { success: false, error: err.message };
    }
  }

  /**
   * 在页面上显示状态提示（用于 content script 直接注入时）
   */
  function showStatus(type, message) {
    // 通过事件通知 popup（如果打开了的话）
    document.dispatchEvent(new CustomEvent('wechat2md-status', {
      detail: { type, message }
    }));
  }

  // 监听来自 popup 的消息
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === 'EXTRACT_ARTICLE') {
      const result = extractArticle();
      sendResponse(result);
      return true; // 保持消息通道异步
    }
  });

  // 页面加载完成后，自动在 js_content 中找到所有图片的 data-src
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      console.log('[WeChat2MD] content script 已加载，等待用户触发转换');
    });
  } else {
    console.log('[WeChat2MD] content script 已加载，等待用户触发转换');
  }

})();
