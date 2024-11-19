const cheerio = require('cheerio');
const axios = require('axios');
const { URL } = require('url');

async function clipWebContent(url) {
  try {
    // 验证URL
    const parsedUrl = new URL(url);
    
    // 添加请求头，模拟浏览器行为
    const response = await axios.get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8'
      }
    });

    const $ = cheerio.load(response.data);
    
    // 移除不需要的元素
    $('script').remove();
    $('style').remove();
    $('iframe').remove();
    $('nav').remove();
    $('header').remove();
    $('footer').remove();
    
    // 获取主要内容区域（可根据具体网站调整选择器）
    const mainContent = $('article, .content, .post, main').first();
    const content = mainContent.length ? mainContent.html() : $('body').html();
    
    // 处理图片路径为绝对路径
    $('img').each((i, elem) => {
      const src = $(elem).attr('src');
      if (src && !src.startsWith('http')) {
        $(elem).attr('src', new URL(src, parsedUrl.origin).href);
      }
    });

    const title = $('title').text().trim() || $('h1').first().text().trim();
    
    return { title, content };
  } catch (error) {
    console.error('Error clipping web content:', error);
    throw error;
  }
}

module.exports = {
  clipWebContent
};
