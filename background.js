// 电子书提取器 - 后台服务

let extractionState = {
  isRunning: false,
  isPaused: false,
  bookTitle: '',
  directory: [],
  currentIndex: 0,
  extractedChapters: [],
  startTime: null,
  status: 'idle',
  isCompleted: false
};

let progressInterval = null;

chrome.runtime.onMessage.addListener(async function(request, sender, sendResponse) {
  switch (request.action) {
    case 'startExtraction':
      await startExtraction(request.data);
      sendResponse({ success: true });
      break;
    case 'pauseExtraction':
      pauseExtraction();
      sendResponse({ success: true });
      break;
    case 'resumeExtraction':
      resumeExtraction();
      sendResponse({ success: true });
      break;
    case 'cancelExtraction':
      await cancelExtraction(request.saveCancelled);
      sendResponse({ success: true });
      break;
    case 'getExtractionState':
      sendResponse(extractionState);
      break;
    case 'downloadBook':
      // 直接返回markdown内容，让popup处理下载
      const markdown = generateFullBookMarkdown(
        extractionState.bookTitle,
        extractionState.extractedChapters,
        request.isPartial || false
      );
      sendResponse({ success: true, markdown: markdown, isPartial: request.isPartial || false });
      break;
    case 'extractChapter':
      const result = await extractChapterContent(request.tabId, request.url);
      sendResponse(result);
      break;
    default:
      sendResponse({ success: false, error: '未知操作' });
  }
  return true;
});

async function startExtraction(data) {
  extractionState = {
    isRunning: true,
    isPaused: false,
    bookTitle: data.bookTitle || '未知小说',
    directory: data.directory || [],
    currentIndex: data.startIndex || 0,
    extractedChapters: data.extractedChapters || [],
    startTime: Date.now(),
    status: 'running',
    isCompleted: false
  };

  await saveProgress();
  notifyPopup('started');

  await runExtractionLoop();
}

async function runExtractionLoop() {
  while (extractionState.isRunning && !extractionState.isPaused) {
    if (extractionState.currentIndex >= extractionState.directory.length) {
      await finishExtraction();
      break;
    }

    const chapter = extractionState.directory[extractionState.currentIndex];
    
    notifyPopup('progress', {
      currentIndex: extractionState.currentIndex,
      total: extractionState.directory.length,
      chapterTitle: chapter.title,
      status: 'extracting'
    });

    try {
      const result = await extractChapter(chapter);
      if (result.success) {
        extractionState.extractedChapters.push({
          title: chapter.title,
          url: chapter.url,
          content: result.content
        });
        
        extractionState.currentIndex++;
        await saveProgress();

        notifyPopup('progress', {
          currentIndex: extractionState.currentIndex,
          total: extractionState.directory.length,
          chapterTitle: chapter.title,
          status: 'completed'
        });
      } else {
        console.error(`提取章节 ${chapter.title} 失败:`, result.error);
        extractionState.currentIndex++;
      }
    } catch (error) {
      console.error(`提取章节 ${chapter.title} 异常:`, error);
      extractionState.currentIndex++;
    }

    await delay(1000);
  }
}

async function extractChapter(chapter) {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) {
      return { success: false, error: '无法获取标签页' };
    }

    await chrome.tabs.update(tab.id, { url: chapter.url });
    await delay(2500);

    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['content.js']
      });
    } catch (e) {
      // 脚本可能已存在
    }

    await delay(500);

    for (let i = 0; i < 3; i++) {
      try {
        const response = await chrome.tabs.sendMessage(tab.id, { action: 'extractContent' });
        if (response.success && response.data) {
          return { success: true, content: response.data.content };
        }
      } catch (error) {
        if (i < 2) await delay(500);
      }
    }

    return { success: false, error: '提取失败' };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

function pauseExtraction() {
  extractionState.isPaused = true;
  extractionState.status = 'paused';
  saveProgress();
  notifyPopup('paused');
}

function resumeExtraction() {
  extractionState.isPaused = false;
  extractionState.status = 'running';
  saveProgress();
  notifyPopup('resumed');
  runExtractionLoop();
}

async function cancelExtraction(saveCancelled) {
  extractionState.isRunning = false;
  extractionState.isPaused = false;
  
  // 通知content script退出阅读模式
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab && tab.id) {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['content.js']
      });
      await chrome.tabs.sendMessage(tab.id, { action: 'exitReaderMode' });
    }
  } catch (e) {
    console.log('清理阅读模式失败:', e);
  }
  
  if (saveCancelled && extractionState.extractedChapters.length > 0) {
    // 保存已提取的内容，标记为部分完成
    extractionState.status = 'partial';
    extractionState.isCompleted = true;
    await saveProgress();
    notifyPopup('partial');
  } else {
    // 丢弃所有内容
    extractionState.status = 'cancelled';
    extractionState.isCompleted = false;
    await chrome.storage.local.remove('extractionProgress');
    notifyPopup('cancelled');
  }
}

async function finishExtraction() {
  extractionState.isRunning = false;
  extractionState.isPaused = false;
  extractionState.status = 'completed';
  extractionState.isCompleted = true;

  // 保存完成状态，让用户可以稍后下载
  await saveProgress();

  notifyPopup('completed', {
    totalChapters: extractionState.directory.length,
    extractedCount: extractionState.extractedChapters.length
  });
}

function generateFullBookMarkdown(bookTitle, chapters, isPartial) {
  let md = `# ${bookTitle}${isPartial ? '（部分）' : ''}\n\n`;
  md += `> 提取时间：${new Date().toLocaleString('zh-CN')}\n`;
  md += `> 章节数量：${chapters.length} 章${isPartial ? '（部分提取）' : ''}\n\n`;
  md += `---\n\n`;

  md += `## 📋 目录\n\n`;
  chapters.forEach((chapter, index) => {
    const chapterNum = index + 1;
    md += `${chapterNum}. [${chapter.title}](#${encodeURIComponent(chapter.title)})\n`;
  });
  md += `\n---\n\n`;

  chapters.forEach((chapter, index) => {
    const chapterNum = index + 1;
    md += `## ${chapterNum}. ${chapter.title}\n\n`;
    md += `> 来源：${chapter.url}\n\n`;
    md += chapter.content;
    md += `\n\n---\n\n`;
  });

  return md;
}

async function saveProgress() {
  const progress = {
    bookTitle: extractionState.bookTitle,
    directory: extractionState.directory,
    currentIndex: extractionState.currentIndex,
    extractedChapters: extractionState.extractedChapters,
    status: extractionState.status,
    isCompleted: extractionState.isCompleted
  };
  await chrome.storage.local.set({ extractionProgress: progress });
}

async function loadProgress() {
  const result = await chrome.storage.local.get('extractionProgress');
  if (result.extractionProgress) {
    return result.extractionProgress;
  }
  return null;
}

function notifyPopup(event, data = {}) {
  chrome.runtime.sendMessage({
    type: 'extractionEvent',
    event: event,
    data: data,
    state: extractionState
  }).catch(() => {
    // popup可能已关闭，忽略错误
  });
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

chrome.runtime.onStartup.addListener(async () => {
  const progress = await loadProgress();
  if (progress) {
    extractionState = {
      ...progress,
      isRunning: false,
      isPaused: progress.status === 'paused',
      status: progress.status
    };
  }
});

chrome.runtime.onInstalled.addListener(async () => {
  const progress = await loadProgress();
  if (progress) {
    extractionState = {
      ...progress,
      isRunning: false,
      isPaused: progress.status === 'paused',
      status: progress.status
    };
  }
});
