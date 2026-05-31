// 电子书提取器 - 内容脚本

// 预定义广告选择器
const adSelectors = [
  '[class*="ad"], [class*="Ad"], [class*="AD"]',
  '[id*="ad"], [id*="Ad"], [id*="AD"]',
  '[class*="advertisement"], [class*="promotion"]',
  '[class*="banner"], [class*="pop"]',
  'iframe[src*="ad"], iframe[src*="advert"]',
  '.gg, .adsbygoogle, .google-auto-placed',
  '[style*="position: fixed"], [style*="position:fixed"]',
  '[style*="position: sticky"], [style*="position:sticky"]',
  '.ad-container, .ad-wrapper, .ad-box',
  '.promo, .promotion, .sponsor',
  '[data-ad], [data-ad-client], [data-ad-slot]'
];

// 预定义广告关键词
const adKeywords = [
  '广告', '推广', '赞助', 'AD', 'ad',
  '点击进入', '立即下载', '限时', '特惠',
  '推荐阅读', '猜你喜欢', '精彩推荐',
  '弹窗', '浮窗', '广告位', '推广链接',
  '赞助商', 'sponsored', 'promo'
];

// 常见广告尺寸
const adSizes = [
  { w: 300, h: 250 },
  { w: 728, h: 90 },
  { w: 160, h: 600 },
  { w: 320, h: 50 },
  { w: 336, h: 280 },
  { w: 970, h: 250 },
  { w: 250, h: 250 },
  { w: 200, h: 200 }
];

// 当前状态
let isReaderMode = false;
let originalBody = null;
let mutationObserver = null;

// 监听来自popup的消息
chrome.runtime.onMessage.addListener(function(request, sender, sendResponse) {
  switch (request.action) {
    case 'extractContent':
      const result = extractContent();
      sendResponse(result);
      break;
    case 'cleanAds':
      cleanAds();
      sendResponse({ success: true });
      break;
    case 'applySetting':
      applySetting(request.key, request.value);
      sendResponse({ success: true });
      break;
    case 'getDirectory':
      const directoryResult = extractDirectory();
      sendResponse(directoryResult);
      break;
    case 'exitReaderMode':
      exitReaderMode();
      sendResponse({ success: true });
      break;
  }
  return true;
});

// 提取内容并进入阅读模式
function extractContent() {
  try {
    if (!originalBody) {
      originalBody = document.body.innerHTML;
    }

    // 先清理广告
    cleanAds();

    // 提取书名
    const bookTitle = extractBookTitle();

    // 提取章节标题
    const chapterTitle = extractChapterTitle();

    // 提取正文内容
    const content = extractMainContent();

    if (!content) {
      return { success: false, error: '未能找到正文内容' };
    }

    // 计算字数
    const contentLength = content.replace(/\s/g, '').length;

    // 显示阅读模式
    showReaderMode(content, chapterTitle);

    return {
      success: true,
      data: {
        bookTitle: bookTitle,
        chapterTitle: chapterTitle,
        content: content,
        contentLength: contentLength,
        url: window.location.href
      }
    };
  } catch (error) {
    console.error('提取内容失败:', error);
    return { success: false, error: error.message };
  }
}

// 提取目录
function extractDirectory() {
  try {
    const bookTitle = extractBookTitle();
    const directory = findDirectory();

    if (!directory || directory.length === 0) {
      return { success: false, error: '未能找到目录' };
    }

    return {
      success: true,
      bookTitle: bookTitle,
      directory: directory
    };
  } catch (error) {
    console.error('提取目录失败:', error);
    return { success: false, error: error.message };
  }
}

// 查找目录
function findDirectory() {
  const directory = [];
  const baseUrl = window.location.origin;

  // 判断是否是目录页面（章节数量阈值）
  const hasManyLinks = document.querySelectorAll('a[href]').length > 10;
  if (!hasManyLinks) {
    console.log('当前页面链接数量较少，可能不是目录页');
  }

  // 尝试多种方式查找目录
  const methods = [
    findDirectoryByList,
    findDirectoryByLinks,
    findDirectoryByNav
  ];

  for (const method of methods) {
    try {
      const result = method(baseUrl);
      if (result && result.length >= 5) {
        return result;
      }
    } catch (error) {
      console.log('目录查找方法失败:', error.message);
    }
  }

  // 如果找到的章节太少，返回空数组（可能是章节页面）
  if (directory.length > 0 && directory.length < 5) {
    console.log(`找到 ${directory.length} 个章节，可能不是完整目录`);
  }

  return directory;
}

// 方法1：通过列表查找
function findDirectoryByList(baseUrl) {
  const directory = [];
  const listSelectors = [
    '.list', '.chapter-list', '#list', '#chapter-list',
    '.catalog', '#catalog', '.directory', '#directory',
    '.contents', '#contents', '.chapters', '#chapters'
  ];

  for (const selector of listSelectors) {
    const container = document.querySelector(selector);
    if (container) {
      const links = container.querySelectorAll('a[href]');
      links.forEach(link => {
        const href = link.getAttribute('href');
        const title = link.textContent.trim();

        if (isChapterLink(title, href)) {
          const fullUrl = resolveUrl(href, baseUrl);
          directory.push({ title, url: fullUrl });
        }
      });
    }
  }

  return directory;
}

// 方法2：通过所有链接查找
function findDirectoryByLinks(baseUrl) {
  const directory = [];
  const allLinks = document.querySelectorAll('a[href]');
  const chapterPatterns = [
    /第[\d一二三四五六七八九十百千]+章/,
    /第[\d一二三四五六七八九十百千]+节/,
    /[\d]+[\.]?[\s]*[章节]/,
    /^[\d]+[\.]?[\s]*/,
    /章[\d]+/
  ];

  allLinks.forEach(link => {
    const href = link.getAttribute('href');
    const title = link.textContent.trim();

    if (isChapterLink(title, href)) {
      // 检查是否匹配章节模式
      const matchesPattern = chapterPatterns.some(pattern => pattern.test(title));
      if (matchesPattern || href.includes('chapter') || href.includes('章')) {
        const fullUrl = resolveUrl(href, baseUrl);
        directory.push({ title, url: fullUrl });
      }
    }
  });

  return directory;
}

// 方法3：通过导航元素查找
function findDirectoryByNav(baseUrl) {
  const directory = [];
  const navSelectors = [
    'nav', '.nav', '#nav',
    'ul', 'ol',
    '.list-group', '.list-unstyled'
  ];

  for (const selector of navSelectors) {
    const containers = document.querySelectorAll(selector);
    containers.forEach(container => {
      const links = container.querySelectorAll('a[href]');
      if (links.length >= 3) {
        links.forEach(link => {
          const href = link.getAttribute('href');
          const title = link.textContent.trim();

          if (isChapterLink(title, href)) {
            const fullUrl = resolveUrl(href, baseUrl);
            directory.push({ title, url: fullUrl });
          }
        });
      }
    });
  }

  return directory;
}

// 判断是否为章节链接
function isChapterLink(title, href) {
  if (!title || !href) return false;
  if (title.length < 1 || title.length > 100) return false;
  if (href.length < 1 || href.length > 500) return false;
  if (href.startsWith('javascript:')) return false;
  if (href.startsWith('#')) return false;
  if (title.includes('上一章') || title.includes('下一章')) return false;
  if (title.includes('首页') || title.includes('目录')) return false;
  if (title.includes('返回') || title.includes('收藏')) return false;
  return true;
}

// 解析URL
function resolveUrl(href, baseUrl) {
  if (href.startsWith('http://') || href.startsWith('https://')) {
    return href;
  } else if (href.startsWith('/')) {
    return baseUrl + href;
  } else {
    return baseUrl + '/' + href;
  }
}

// 提取书名
function extractBookTitle() {
  const selectors = [
    'h1.book-title',
    '.book-title',
    '#book-name',
    'meta[property="og:title"]',
    'meta[name="title"]',
    'h1:first-of-type',
    '.title:first-of-type'
  ];

  for (const selector of selectors) {
    const el = document.querySelector(selector);
    if (el) {
      const text = el.textContent ? el.textContent.trim() : el.getAttribute('content');
      if (text && text.length > 0 && text.length < 100) {
        return text;
      }
    }
  }

  const pageTitle = document.title;
  if (pageTitle) {
    const cleanTitle = pageTitle.split('_')[0].split('-')[0].split('|')[0].trim();
    if (cleanTitle && cleanTitle.length > 0 && cleanTitle.length < 100) {
      return cleanTitle;
    }
  }

  return null;
}

// 提取章节标题
function extractChapterTitle() {
  const selectors = [
    'h1.chapter-title',
    '.chapter-title',
    '#chaptername',
    '.read-title',
    'h1',
    '.title'
  ];

  for (const selector of selectors) {
    const el = document.querySelector(selector);
    if (el) {
      const text = el.textContent.trim();
      if (text && text.length > 0 && text.length < 200) {
        if (text !== extractBookTitle()) {
          return text;
        }
      }
    }
  }

  return null;
}

// 提取主要正文内容
function extractMainContent() {
  let content = document.querySelector('article, main, [role="main"]');
  if (content && content.textContent.trim().length > 100) {
    return processContent(content);
  }

  const candidates = [];
  const allElements = document.querySelectorAll('div, section');

  allElements.forEach(el => {
    const text = el.textContent.trim();
    if (text.length > 200) {
      const childCount = el.children.length;
      const textNodes = el.querySelectorAll('p, div');
      let validTextCount = 0;

      textNodes.forEach(node => {
        const nodeText = node.textContent.trim();
        if (nodeText.length > 20) {
          validTextCount += nodeText.length;
        }
      });

      const density = validTextCount / (textNodes.length + 1);

      if (density > 30) {
        candidates.push({
          element: el,
          score: text.length + density * 10
        });
      }
    }
  });

  if (candidates.length > 0) {
    candidates.sort((a, b) => b.score - a.score);
    return processContent(candidates[0].element);
  }

  const commonSelectors = [
    '#content', '.content', '#reader', '.reader',
    '#novel_content', '.novel_content',
    '#chapter_content', '.chapter_content'
  ];

  for (const selector of commonSelectors) {
    const el = document.querySelector(selector);
    if (el) {
      const text = el.textContent.trim();
      if (text.length > 100) {
        return processContent(el);
      }
    }
  }

  return null;
}

// 处理内容，转换为Markdown格式
function processContent(element) {
  const clone = element.cloneNode(true);

  adSelectors.forEach(selector => {
    const ads = clone.querySelectorAll(selector);
    ads.forEach(ad => ad.remove());
  });

  const paragraphs = clone.querySelectorAll('p, div');
  let markdownContent = '';

  paragraphs.forEach(p => {
    let text = p.textContent.trim();

    if (!text || text.length < 10) return;
    if (adKeywords.some(keyword => text.includes(keyword))) return;

    text = text.replace(/\s+/g, ' ');

    if (text.length > 0) {
      markdownContent += text + '\n\n';
    }
  });

  if (!markdownContent || markdownContent.length < 100) {
    let text = clone.textContent.trim();
    text = text.replace(/\s+/g, '\n\n');

    const lines = text.split('\n').filter(line => line.trim().length > 0);
    markdownContent = lines.map(line => line.trim()).join('\n\n');
  }

  return markdownContent.trim();
}

// 清理广告
function cleanAds() {
  let removedCount = 0;

  adSelectors.forEach(selector => {
    try {
      const elements = document.querySelectorAll(selector);
      elements.forEach(el => {
        if (el.parentNode) {
          el.parentNode.removeChild(el);
          removedCount++;
        }
      });
    } catch (e) {
    }
  });

  const allElements = document.querySelectorAll('*');
  allElements.forEach(el => {
    if (el.childNodes.length === 1 && el.childNodes[0].nodeType === Node.TEXT_NODE) {
      const text = el.textContent.trim();
      if (text && adKeywords.some(keyword => text.includes(keyword))) {
        if (el.parentNode && el.parentNode !== document.body) {
          el.parentNode.removeChild(el);
          removedCount++;
        }
      }
    }
  });

  const allElementsWithSize = document.querySelectorAll('div, span, iframe, img');
  allElementsWithSize.forEach(el => {
    try {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const isAdSize = adSizes.some(size =>
          Math.abs(rect.width - size.w) < 10 &&
          Math.abs(rect.height - size.h) < 10
        );
        if (isAdSize && el.parentNode) {
          el.parentNode.removeChild(el);
          removedCount++;
        }
      }
    } catch (e) {
    }
  });

  const iframes = document.querySelectorAll('iframe');
  iframes.forEach(iframe => {
    if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
      removedCount++;
    }
  });

  console.log(`清理了 ${removedCount} 个广告元素`);
  startDynamicAdMonitoring();
}

// 显示阅读模式
function showReaderMode(content, title) {
  isReaderMode = true;

  const readerContainer = document.createElement('div');
  readerContainer.id = 'dianzishu-reader';
  readerContainer.style.cssText = `
    position: fixed;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    background: #f5f5dc;
    z-index: 999999;
    overflow-y: auto;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  `;

  const header = document.createElement('div');
  header.style.cssText = `
    position: sticky;
    top: 0;
    background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
    color: white;
    padding: 16px 24px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    z-index: 10;
  `;

  const titleEl = document.createElement('h1');
  titleEl.textContent = title || '电子书阅读器';
  titleEl.style.cssText = 'font-size: 18px; margin: 0;';

  const closeBtn = document.createElement('button');
  closeBtn.textContent = '× 关闭';
  closeBtn.style.cssText = `
    background: rgba(255,255,255,0.2);
    border: none;
    color: white;
    padding: 8px 16px;
    border-radius: 4px;
    cursor: pointer;
    font-size: 14px;
  `;
  closeBtn.addEventListener('click', exitReaderMode);

  header.appendChild(titleEl);
  header.appendChild(closeBtn);

  const contentArea = document.createElement('div');
  contentArea.style.cssText = `
    max-width: 800px;
    margin: 0 auto;
    padding: 40px 24px;
    font-size: 18px;
    line-height: 1.8;
    color: #333;
    white-space: pre-wrap;
  `;

  contentArea.textContent = content;

  readerContainer.appendChild(header);
  readerContainer.appendChild(contentArea);

  document.body.style.overflow = 'hidden';
  document.body.style.position = 'fixed';
  document.body.style.top = `-${window.scrollY}px`;
  document.body.appendChild(readerContainer);
}

// 退出阅读模式
function exitReaderMode() {
  isReaderMode = false;
  const readerContainer = document.getElementById('dianzishu-reader');
  if (readerContainer) {
    readerContainer.remove();
  }
  document.body.style.overflow = '';
  document.body.style.position = '';
  document.body.style.top = '';
}

// 动态广告监控
function startDynamicAdMonitoring() {
  if (mutationObserver) {
    mutationObserver.disconnect();
  }

  mutationObserver = new MutationObserver(function(mutations) {
    mutations.forEach(function(mutation) {
      mutation.addedNodes.forEach(function(node) {
        if (node.nodeType === Node.ELEMENT_NODE) {
          checkAndRemoveAd(node);

          if (node.querySelectorAll) {
            adSelectors.forEach(selector => {
              try {
                const ads = node.querySelectorAll(selector);
                ads.forEach(ad => {
                  if (ad.parentNode) {
                    ad.parentNode.removeChild(ad);
                  }
                });
              } catch (e) {
              }
            });
          }
        }
      });
    });
  });

  mutationObserver.observe(document.body, {
    childList: true,
    subtree: true
  });
}

// 检查并移除广告元素
function checkAndRemoveAd(element) {
  try {
    const className = (element.className || '').toString().toLowerCase();
    const id = (element.id || '').toLowerCase();

    if (className.includes('ad') || id.includes('ad') ||
        className.includes('banner') || className.includes('promo')) {
      if (element.parentNode) {
        element.parentNode.removeChild(element);
      }
      return;
    }

    const style = element.getAttribute('style') || '';
    if (style.includes('position: fixed') || style.includes('position:fixed')) {
      if (element.parentNode) {
        element.parentNode.removeChild(element);
      }
    }
  } catch (e) {
  }
}

// 应用设置
function applySetting(key, value) {
  console.log('应用设置:', key, value);
}

// 页面加载完成后自动尝试清理明显的广告
window.addEventListener('load', function() {
  setTimeout(() => {
  }, 1000);
});