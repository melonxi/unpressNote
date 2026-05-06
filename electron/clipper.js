const { JSDOM } = require('jsdom');
const { Readability } = require('@mozilla/readability');
const { BrowserWindow } = require('electron');

async function clipWebContent(url, progressCallback) {
  let window = null;
  
  try {
    progressCallback?.({ status: 'loading', message: '正在创建浏览器窗口...' });
    window = new BrowserWindow({
      width: 1920,
      height: 1080,
      show: false, // 隐藏窗口
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        javascript: true
      }
    });

    progressCallback?.({ status: 'loading', message: '正在加载页面...' });
    await window.loadURL(url);

    progressCallback?.({ status: 'loading', message: '等待页面加载完成...' });
    await window.webContents.executeJavaScript(`
      new Promise((resolve) => {
        if (document.readyState === 'complete') {
          resolve();
        } else {
          window.addEventListener('load', resolve);
        }
      })
    `);

    progressCallback?.({ status: 'loading', message: '正在获取页面内容...' });
    const content = await window.webContents.executeJavaScript(`
      document.documentElement.outerHTML
    `);

    progressCallback?.({ status: 'loading', message: '正在解析页面...' });
    const dom = new JSDOM(content, { url });
    const reader = new Readability(dom.window.document);
    const article = reader.parse();

    if (!article) {
      const title = await window.webContents.executeJavaScript(`
        document.title
      `);
      
      return {
        title: title || '未命名页面',
        content: content
      };
    }

    progressCallback?.({ status: 'success', message: '页面解析完成' });
    return {
      title: article.title,
      content: article.content
    };

  } catch (error) {
    progressCallback?.({ status: 'error', message: `剪藏失败: ${error.message || '未知错误'}` });
    console.error('Error clipping web content:', error);
    throw new Error(`剪藏失败: ${error.message || '未知错误'}`);
  } finally {
    if (window) {
      window.destroy(); // 清理窗口
    }
  }
}

module.exports = {
  clipWebContent
};
