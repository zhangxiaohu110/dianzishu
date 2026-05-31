document.addEventListener('DOMContentLoaded', async function() {
  const extractBtn = document.getElementById('extractBtn');
  const cleanBtn = document.getElementById('cleanBtn');
  const saveBtn = document.getElementById('saveBtn');
  const extractAllBtn = document.getElementById('extractAllBtn');
  const pauseBtn = document.getElementById('pauseBtn');
  const resumeBtn = document.getElementById('resumeBtn');
  const cancelBtn = document.getElementById('cancelBtn');
  const statusText = document.getElementById('statusText');
  const fontSizeSelect = document.getElementById('fontSize');
  const themeSelect = document.getElementById('theme');
  const fileFormatSelect = document.getElementById('fileFormat');
  const downloadModeSelect = document.getElementById('downloadMode');
  const includeMetaCheckbox = document.getElementById('includeMeta');
  const extractedInfo = document.getElementById('extractedInfo');
  const progressSection = document.getElementById('progressSection');
  const progressFill = document.getElementById('progressFill');
  const progressText = document.getElementById('progressText');
  const directorySection = document.getElementById('directorySection');
  const directoryList = document.getElementById('directoryList');
  const bookTitleEl = document.getElementById('bookTitle');
  const chapterTitleEl = document.getElementById('chapterTitle');
  const contentLengthEl = document.getElementById('contentLength');

  let extractedData = null;
  let currentExtractionState = null;

  // 加载保存的设置和恢复之前的提取数据
  await loadSettings();
  await restoreExtractedData();

  // 检查是否有正在进行的提取
  await checkExtractionState();

  // 监听后台消息
  chrome.runtime.onMessage.addListener(function(request, sender, sendResponse) {
    if (request.type === 'extractionEvent') {
      handleExtractionEvent(request.event, request.data, request.state);
    }
  });

  // 提取单章节按钮
  extractBtn.addEventListener('click', async function() {
    if (currentExtractionState?.isRunning) {
      updateStatus('❌ 请先完成当前提取任务');
      return;
    }
    
    updateStatus('正在提取内容...');
    extractBtn.disabled = true;

    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab || !tab.id) throw new Error('无法获取当前标签页');

      await injectContentScript(tab.id);

      let success = false;
      for (let i = 0; i < 3; i++) {
        try {
          const response = await chrome.tabs.sendMessage(tab.id, { action: 'extractContent' });
          if (response.success && response.data) {
            extractedData = response.data;
            await saveExtractedData(extractedData);
            showExtractedInfo(extractedData);
            updateStatus('✅ 内容提取成功！已自动保存，关闭后仍可恢复');
            success = true;
            break;
          }
        } catch (error) {
          if (i < 2) await delay(200 * (i + 1));
        }
      }

      if (!success) {
        updateStatus('❌ 提取失败，请刷新页面重试');
      }
    } catch (error) {
      updateStatus('❌ 提取失败：' + error.message);
      console.error('Extract error:', error);
    } finally {
      extractBtn.disabled = false;
    }
  });

  // 清理广告按钮
  cleanBtn.addEventListener('click', async function() {
    updateStatus('正在清理广告...');
    cleanBtn.disabled = true;

    try {
      const result = await sendMessageToContentScript({ action: 'cleanAds' });
      if (result.success) {
        updateStatus('✅ 广告清理完成！');
      } else {
        updateStatus('❌ 清理失败');
      }
    } catch (error) {
      updateStatus('❌ 清理失败：' + error.message);
      console.error('Clean ads error:', error);
    } finally {
      cleanBtn.disabled = false;
    }
  });

  // 保存按钮
  saveBtn.addEventListener('click', async function() {
    if (!extractedData) {
      updateStatus('❌ 请先提取内容');
      return;
    }

    saveBtn.disabled = true;
    updateStatus('正在保存...');

    try {
      const fileFormat = fileFormatSelect.value;
      const includeMeta = includeMetaCheckbox.checked;
      const content = generateContentByFormat(extractedData, fileFormat, includeMeta);
      const mimeType = getMimeType(fileFormat);
      const blob = new Blob([content], { type: mimeType });
      const filename = generateFilename(extractedData, fileFormat);

      const url = URL.createObjectURL(blob);
      await chrome.downloads.download({ url, filename, saveAs: true });
      URL.revokeObjectURL(url);

      await clearExtractedData();
      updateStatus('✅ 保存成功！文件已下载');
      setTimeout(() => updateStatus('准备就绪'), 2000);
    } catch (error) {
      updateStatus('❌ 保存失败：' + error.message);
      console.error('Save error:', error);
    } finally {
      saveBtn.disabled = false;
    }
  });

  // 批量提取全书按钮
  extractAllBtn.addEventListener('click', async function() {
    if (currentExtractionState?.isRunning) {
      updateStatus('❌ 请先完成当前提取任务');
      return;
    }

    extractedInfo.style.display = 'none';
    directorySection.style.display = 'none';
    progressSection.style.display = 'block';
    progressFill.style.width = '0%';
    progressText.textContent = '正在识别目录...';
    pauseBtn.style.display = 'none';
    resumeBtn.style.display = 'none';

    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab || !tab.id) throw new Error('无法获取当前标签页');

      await injectContentScript(tab.id);

      let directory = null;
      let bookTitle = '未知小说';
      for (let i = 0; i < 3; i++) {
        try {
          const resp = await chrome.tabs.sendMessage(tab.id, { action: 'getDirectory' });
          if (resp.success && resp.directory && resp.directory.length >= 5) {
            directory = resp.directory;
            bookTitle = resp.bookTitle || '未知小说';
            break;
          }
        } catch (error) {
          if (i < 2) await delay(200 * (i + 1));
        }
      }

      if (!directory || directory.length < 5) {
        throw new Error('无法识别目录，请确保在小说目录页（需要至少5个章节链接）');
      }

      progressText.textContent = `📚 ${bookTitle} - 共 ${directory.length} 章`;
      showDirectory(directory);

      await chrome.runtime.sendMessage({
        action: 'startExtraction',
        data: { bookTitle, directory }
      });

      pauseBtn.style.display = 'block';
      resumeBtn.style.display = 'none';
      cancelBtn.style.display = 'block';
      updateStatus('🔄 正在提取全书...');
    } catch (error) {
      progressText.textContent = '❌ ' + error.message;
      updateStatus('❌ 批量提取失败：' + error.message);
      console.error('Batch extract error:', error);
    }
  });

  // 暂停按钮
  pauseBtn.addEventListener('click', async function() {
    await chrome.runtime.sendMessage({ action: 'pauseExtraction' });
    pauseBtn.style.display = 'none';
    resumeBtn.style.display = 'block';
  });

  // 继续按钮
  resumeBtn.addEventListener('click', async function() {
    await chrome.runtime.sendMessage({ action: 'resumeExtraction' });
    resumeBtn.style.display = 'none';
    pauseBtn.style.display = 'block';
  });

  // 取消按钮
  cancelBtn.addEventListener('click', async function() {
    if (currentExtractionState && !currentExtractionState.isPaused) {
      await chrome.runtime.sendMessage({ action: 'pauseExtraction' });
    }
    
    const extractedCount = currentExtractionState?.extractedChapters?.length || 0;
    
    if (extractedCount > 0) {
      const confirm = window.confirm(`已提取 ${extractedCount} 个章节，是否要保存这些内容？\n\n点击「确定」保存已提取内容\n点击「取消」丢弃所有内容`);
      
      if (confirm) {
        await chrome.runtime.sendMessage({ action: 'cancelExtraction', saveCancelled: true });
      } else {
        await chrome.runtime.sendMessage({ action: 'cancelExtraction', saveCancelled: false });
      }
    } else {
      await chrome.runtime.sendMessage({ action: 'cancelExtraction', saveCancelled: false });
      progressSection.style.display = 'none';
      updateStatus('⏹ 提取已取消');
    }
  });

  // 字体大小变化
  fontSizeSelect.addEventListener('change', async function() {
    await saveSetting('fontSize', this.value);
    applySettingToTab('fontSize', this.value);
  });

  // 主题变化
  themeSelect.addEventListener('change', async function() {
    await saveSetting('theme', this.value);
    applySettingToTab('theme', this.value);
  });

  // 文件格式变化
  fileFormatSelect.addEventListener('change', async function() {
    await saveSetting('fileFormat', this.value);
  });

  // 下载模式变化
  downloadModeSelect.addEventListener('change', async function() {
    await saveSetting('downloadMode', this.value);
  });

  // 元信息选项变化
  includeMetaCheckbox.addEventListener('change', async function() {
    await saveSetting('includeMeta', this.checked);
  });

  async function saveExtractedData(data) {
    try {
      await chrome.storage.local.set({ 'extractedData': data });
    } catch (e) {
      console.error('保存提取数据失败:', e);
    }
  }

  async function restoreExtractedData() {
    try {
      const result = await chrome.storage.local.get('extractedData');
      if (result.extractedData) {
        extractedData = result.extractedData;
        showExtractedInfo(extractedData);
        updateStatus('⚠️ 检测到之前提取的数据已恢复');
      }
    } catch (e) {
      console.error('恢复提取数据失败:', e);
    }
  }

  async function clearExtractedData() {
    try {
      await chrome.storage.local.remove('extractedData');
      extractedData = null;
    } catch (e) {
      console.error('清除提取数据失败:', e);
    }
  }

  function cleanupDownloadBtn() {
    const downloadBtn = document.getElementById('downloadCompletedBtn');
    if (downloadBtn) {
      downloadBtn.remove();
    }
  }

  function addDownloadButton(parentElement, chapterCount, isPartial) {
    let downloadBtn = document.getElementById('downloadCompletedBtn');
    if (!downloadBtn) {
      downloadBtn = document.createElement('button');
      downloadBtn.id = 'downloadCompletedBtn';
      downloadBtn.textContent = isPartial ? '📥 下载已提取内容' : '📥 下载书籍';
      downloadBtn.className = isPartial ? 'btn btn-warning' : 'btn btn-success';
      downloadBtn.style.marginTop = '10px';
      downloadBtn.style.width = '100%';
      downloadBtn.addEventListener('click', async () => {
        await downloadFile(isPartial);
      });
      parentElement.appendChild(downloadBtn);
    }
  }

  async function downloadFile(isPartial) {
    try {
      const fileFormat = fileFormatSelect.value;
      const downloadMode = downloadModeSelect.value;
      const includeMeta = includeMetaCheckbox.checked;
      
      updateStatus('⏳ 正在获取内容...');
      
      const state = currentExtractionState;
      if (!state || !state.extractedChapters || state.extractedChapters.length === 0) {
        updateStatus('❌ 没有可下载的内容');
        return;
      }

      const bookTitle = (state.bookTitle || '电子书').replace(/[\\/:*?"<>|]/g, '').trim();

      if (downloadMode === 'multiple') {
        updateStatus(`⏳ 正在下载 ${state.extractedChapters.length} 个文件...`);
        
        for (let i = 0; i < state.extractedChapters.length; i++) {
          const chapter = state.extractedChapters[i];
          const chapterContent = generateSingleChapterContent(chapter, bookTitle, i + 1, fileFormat, includeMeta);
          const mimeType = getMimeType(fileFormat);
          const blob = new Blob([chapterContent], { type: mimeType });
          const url = URL.createObjectURL(blob);
          
          const chapterTitle = chapter.title.replace(/[\\/:*?"<>|]/g, '').trim();
          const filename = `${bookTitle}/第${i + 1}章_${chapterTitle}.${fileFormat}`;
          
          try {
            await chrome.downloads.download({
              url: url,
              filename: filename,
              saveAs: false
            });
          } catch (err) {
            console.error(`下载第${i + 1}章失败:`, err);
          }
          
          URL.revokeObjectURL(url);
          
          progressFill.style.width = `${((i + 1) / state.extractedChapters.length * 100).toFixed(1)}%`;
          progressText.textContent = `正在下载第 ${i + 1}/${state.extractedChapters.length} 章...`;
        }

        setTimeout(async () => {
          await chrome.storage.local.remove('extractionProgress');
          updateStatus('✅ 全部文件下载完成！');
        }, 1000);

      } else {
        const fullContent = generateFullBookContent(state.bookTitle, state.extractedChapters, fileFormat, includeMeta, isPartial);
        const mimeType = getMimeType(fileFormat);
        const blob = new Blob([fullContent], { type: mimeType });
        const url = URL.createObjectURL(blob);
        const suffix = isPartial ? '_部分' : '_全本';
        const filename = `${bookTitle}${suffix}_${new Date().toISOString().slice(0, 10)}.${fileFormat}`;
        
        updateStatus('⏳ 正在下载...');
        
        await chrome.downloads.download({
          url: url,
          filename: filename,
          saveAs: true
        });
        
        setTimeout(async () => {
          await chrome.storage.local.remove('extractionProgress');
          updateStatus('✅ 下载完成！');
        }, 3000);
        
        URL.revokeObjectURL(url);
      }
    } catch (error) {
      console.error('下载失败:', error);
      updateStatus('❌ 下载失败: ' + error.message);
    }
  }

  // 根据格式生成内容
  function generateContentByFormat(data, format, includeMeta) {
    switch (format) {
      case 'txt':
        return generateTxtContent(data, includeMeta);
      case 'json':
        return generateJsonContent(data, includeMeta);
      case 'md':
        return generateMarkdown(data, includeMeta);
      default:
        return generateMarkdown(data, includeMeta);
    }
  }

  // 生成TXT格式
  function generateTxtContent(data, includeMeta) {
    let txt = '';
    if (data.bookTitle) txt += `${data.bookTitle}\n\n`;
    if (data.chapterTitle) txt += `${data.chapterTitle}\n\n`;
    if (includeMeta) {
      txt += `来源：${data.url || '未知'}\n`;
      txt += `提取时间：${new Date().toLocaleString('zh-CN')}\n\n`;
      txt += `----------------------------------------\n\n`;
    }
    txt += data.content;
    return txt;
  }

  // 生成JSON格式
  function generateJsonContent(data, includeMeta) {
    const jsonObj = {
      bookTitle: data.bookTitle || '',
      chapterTitle: data.chapterTitle || '',
      content: data.content
    };
    if (includeMeta) {
      jsonObj.url = data.url || '';
      jsonObj.extractTime = new Date().toLocaleString('zh-CN');
    }
    return JSON.stringify(jsonObj, null, 2);
  }

  // 生成Markdown格式
  function generateMarkdown(data, includeMeta) {
    let md = '';
    if (data.bookTitle) md += `# ${data.bookTitle}\n\n`;
    if (data.chapterTitle) md += `## ${data.chapterTitle}\n\n`;
    if (includeMeta) {
      md += `> 来源：${data.url || '未知'}\n`;
      md += `> 提取时间：${new Date().toLocaleString('zh-CN')}\n\n`;
      md += `---\n\n`;
    }
    md += data.content;
    return md;
  }

  // 生成单章节内容
  function generateSingleChapterContent(chapter, bookTitle, chapterNum, format, includeMeta) {
    const data = {
      bookTitle: bookTitle,
      chapterTitle: chapter.title,
      content: chapter.content,
      url: chapter.url
    };
    return generateContentByFormat(data, format, includeMeta);
  }

  // 生成全书内容
  function generateFullBookContent(bookTitle, chapters, format, includeMeta, isPartial) {
    switch (format) {
      case 'txt':
        return generateFullBookTxt(bookTitle, chapters, includeMeta, isPartial);
      case 'json':
        return generateFullBookJson(bookTitle, chapters, includeMeta, isPartial);
      case 'md':
        return generateFullBookMarkdown(bookTitle, chapters, includeMeta, isPartial);
      default:
        return generateFullBookMarkdown(bookTitle, chapters, includeMeta, isPartial);
    }
  }

  // 全书TXT格式
  function generateFullBookTxt(bookTitle, chapters, includeMeta, isPartial) {
    let txt = `${bookTitle}${isPartial ? '（部分）' : ''}\n\n`;
    if (includeMeta) {
      txt += `提取时间：${new Date().toLocaleString('zh-CN')}\n`;
      txt += `章节数量：${chapters.length} 章${isPartial ? '（部分提取）' : ''}\n\n`;
      txt += `========================================\n\n`;
    }
    
    txt += `目录：\n\n`;
    chapters.forEach((chapter, index) => {
      txt += `${index + 1}. ${chapter.title}\n`;
    });
    txt += `\n========================================\n\n`;
    
    chapters.forEach((chapter, index) => {
      txt += `第${index + 1}章 ${chapter.title}\n\n`;
      if (includeMeta) {
        txt += `来源：${chapter.url || '未知'}\n\n`;
        txt += `----------------------------------------\n\n`;
      }
      txt += chapter.content;
      txt += `\n\n========================================\n\n`;
    });
    
    return txt;
  }

  // 全书JSON格式
  function generateFullBookJson(bookTitle, chapters, includeMeta, isPartial) {
    const jsonObj = {
      bookTitle: bookTitle + (isPartial ? '（部分）' : ''),
      chapters: chapters.map((chapter, index) => {
        const chapterObj = {
          chapterNum: index + 1,
          title: chapter.title,
          content: chapter.content
        };
        if (includeMeta) {
          chapterObj.url = chapter.url || '';
        }
        return chapterObj;
      })
    };
    if (includeMeta) {
      jsonObj.extractTime = new Date().toLocaleString('zh-CN');
      jsonObj.totalChapters = chapters.length;
      jsonObj.isPartial = isPartial;
    }
    return JSON.stringify(jsonObj, null, 2);
  }

  // 全书Markdown格式
  function generateFullBookMarkdown(bookTitle, chapters, includeMeta, isPartial) {
    let md = `# ${bookTitle}${isPartial ? '（部分）' : ''}\n\n`;
    if (includeMeta) {
      md += `> 提取时间：${new Date().toLocaleString('zh-CN')}\n`;
      md += `> 章节数量：${chapters.length} 章${isPartial ? '（部分提取）' : ''}\n\n`;
      md += `---\n\n`;
    }

    md += `## 📋 目录\n\n`;
    chapters.forEach((chapter, index) => {
      md += `${index + 1}. [${chapter.title}](#${encodeURIComponent(chapter.title)})\n`;
    });
    md += `\n---\n\n`;

    chapters.forEach((chapter, index) => {
      md += `## ${index + 1}. ${chapter.title}\n\n`;
      if (includeMeta) {
        md += `> 来源：${chapter.url}\n\n`;
      }
      md += chapter.content;
      md += `\n\n---\n\n`;
    });

    return md;
  }

  // 获取MIME类型
  function getMimeType(format) {
    switch (format) {
      case 'txt':
        return 'text/plain;charset=utf-8';
      case 'json':
        return 'application/json;charset=utf-8';
      case 'md':
        return 'text/markdown;charset=utf-8';
      default:
        return 'text/markdown;charset=utf-8';
    }
  }

  // 生成文件名
  function generateFilename(data, format) {
    let filename = '';
    if (data.bookTitle) filename += data.bookTitle;
    if (data.chapterTitle) filename += '_' + data.chapterTitle;
    filename = filename.replace(/[\\/:*?"<>|]/g, '').trim();
    if (!filename) filename = '未命名小说';
    const timestamp = new Date().toISOString().slice(0, 10);
    filename += '_' + timestamp + '.' + format;
    return filename;
  }

  function handleExtractionEvent(event, data, state) {
    currentExtractionState = state;

    switch (event) {
      case 'started':
        cleanupDownloadBtn();
        progressSection.style.display = 'block';
        progressText.textContent = '开始提取...';
        pauseBtn.style.display = 'block';
        resumeBtn.style.display = 'none';
        cancelBtn.style.display = 'block';
        break;
      case 'progress':
        const progress = ((data.currentIndex + 1) / data.total * 100).toFixed(1);
        progressFill.style.width = `${progress}%`;
        progressText.textContent = `${data.status === 'extracting' ? '⏳' : '✅'} ${data.chapterTitle} (${data.currentIndex + 1}/${data.total})`;
        pauseBtn.style.display = 'block';
        resumeBtn.style.display = 'none';
        cancelBtn.style.display = 'block';
        break;
      case 'paused':
        cleanupDownloadBtn();
        progressSection.style.display = 'block';
        progressText.textContent = '⏸ 已暂停';
        pauseBtn.style.display = 'none';
        resumeBtn.style.display = 'block';
        cancelBtn.style.display = 'block';
        updateStatus('⏸ 提取已暂停');
        break;
      case 'resumed':
        cleanupDownloadBtn();
        progressSection.style.display = 'block';
        progressText.textContent = '▶ 继续提取...';
        resumeBtn.style.display = 'none';
        pauseBtn.style.display = 'block';
        cancelBtn.style.display = 'block';
        updateStatus('▶ 提取已继续');
        break;
      case 'cancelled':
        cleanupDownloadBtn();
        progressSection.style.display = 'none';
        pauseBtn.style.display = 'none';
        resumeBtn.style.display = 'none';
        cancelBtn.style.display = 'block';
        updateStatus('⏹ 提取已取消，内容已丢弃');
        cleanupReaderMode();
        break;
      case 'partial':
        progressFill.style.width = '100%';
        progressText.textContent = `✅ 部分提取完成！共提取 ${state.extractedChapters?.length || 0} 章`;
        pauseBtn.style.display = 'none';
        resumeBtn.style.display = 'none';
        cancelBtn.style.display = 'none';
        updateStatus('✅ 提取已取消，已保存部分内容！');
        cleanupReaderMode();
        addDownloadButton(progressSection, state.extractedChapters?.length || 0, true);
        break;
      case 'completed':
        progressFill.style.width = '100%';
        progressText.textContent = `✅ 完成！共提取 ${data.extractedCount} 章`;
        pauseBtn.style.display = 'none';
        resumeBtn.style.display = 'none';
        cancelBtn.style.display = 'none';
        updateStatus('✅ 全书提取完成！');
        cleanupReaderMode();
        addDownloadButton(progressSection, data.extractedCount, false);
        break;
    }
  }

  async function cleanupReaderMode() {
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
  }

  async function checkExtractionState() {
    try {
      const state = await chrome.runtime.sendMessage({ action: 'getExtractionState' });
      if (state) {
        currentExtractionState = state;
        if (state.isCompleted && state.extractedChapters.length > 0) {
          if (state.status === 'partial') {
            progressSection.style.display = 'block';
            progressFill.style.width = '100%';
            progressText.textContent = `✅ ${state.bookTitle} 部分提取完成！(共 ${state.extractedChapters.length} 章)`;
            pauseBtn.style.display = 'none';
            resumeBtn.style.display = 'none';
            cancelBtn.style.display = 'none';
            addDownloadButton(progressSection, state.extractedChapters.length, true);
            updateStatus('✅ 检测到部分提取的内容，点击下载！');
          } else {
            progressSection.style.display = 'block';
            progressFill.style.width = '100%';
            progressText.textContent = `✅ ${state.bookTitle} 已提取完成！(共 ${state.extractedChapters.length} 章)`;
            pauseBtn.style.display = 'none';
            resumeBtn.style.display = 'none';
            cancelBtn.style.display = 'none';
            addDownloadButton(progressSection, state.extractedChapters.length, false);
            updateStatus('✅ 检测到已完成的提取，点击下载书籍！');
          }
        } else if (state.isRunning || state.isPaused) {
          progressSection.style.display = 'block';
          const progress = (state.currentIndex / state.directory.length * 100).toFixed(1);
          progressFill.style.width = `${progress}%`;
          progressText.textContent = `⏳ ${state.directory[state.currentIndex]?.title || '提取中'} (${state.currentIndex}/${state.directory.length})`;
          pauseBtn.style.display = state.isPaused ? 'none' : 'block';
          resumeBtn.style.display = state.isPaused ? 'block' : 'none';
          cancelBtn.style.display = 'block';
          updateStatus(state.isPaused ? '⏸ 提取已暂停' : '🔄 正在提取...');
        }
      }
    } catch (error) {
      // 后台可能未启动，忽略
    }
  }

  function showExtractedInfo(data) {
    extractedInfo.style.display = 'block';
    progressSection.style.display = 'none';
    bookTitleEl.textContent = '📖 书名：' + (data.bookTitle || '未识别');
    chapterTitleEl.textContent = '📑 章节：' + (data.chapterTitle || '未识别');
    contentLengthEl.textContent = '📝 字数：约 ' + data.contentLength + ' 字';
  }

  function showDirectory(directory) {
    directorySection.style.display = 'block';
    directoryList.innerHTML = '';
    directory.slice(0, 10).forEach((chapter, index) => {
      const item = document.createElement('div');
      item.className = 'directory-list-item';
      item.textContent = `${index + 1}. ${chapter.title}`;
      directoryList.appendChild(item);
    });
    if (directory.length > 10) {
      const moreItem = document.createElement('div');
      moreItem.className = 'directory-list-item';
      moreItem.textContent = `... 还有 ${directory.length - 10} 章`;
      directoryList.appendChild(moreItem);
    }
  }

  function updateStatus(text) {
    statusText.textContent = text;
  }

  async function saveSetting(key, value) {
    await chrome.storage.local.set({ [key]: value });
  }

  async function loadSettings() {
    const result = await chrome.storage.local.get(['fontSize', 'theme', 'fileFormat', 'downloadMode', 'includeMeta']);
    if (result.fontSize) fontSizeSelect.value = result.fontSize;
    if (result.theme) themeSelect.value = result.theme;
    if (result.fileFormat) fileFormatSelect.value = result.fileFormat;
    if (result.downloadMode) downloadModeSelect.value = result.downloadMode;
    if (result.includeMeta !== undefined) includeMetaCheckbox.checked = result.includeMeta;
  }

  async function injectContentScript(tabId) {
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
    } catch (e) {}
    await delay(100);
  }

  async function sendMessageToContentScript(message, maxRetries = 3) {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) throw new Error('无法获取当前标签页');
    await injectContentScript(tab.id);

    for (let i = 0; i < maxRetries; i++) {
      try {
        return await chrome.tabs.sendMessage(tab.id, message);
      } catch (error) {
        if (i < maxRetries - 1) await delay(200 * (i + 1));
      }
    }
    throw new Error('发送消息失败');
  }

  async function applySettingToTab(key, value) {
    try {
      await sendMessageToContentScript({ action: 'applySetting', key, value });
    } catch (error) {
      console.error('Apply setting error:', error);
    }
  }

  function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
});