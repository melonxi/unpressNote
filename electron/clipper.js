const cheerio = require('cheerio');
const axios = require('axios');

async function clipWebContent(url) {
  try {
    const response = await axios.get(url);
    const $ = cheerio.load(response.data);
    const title = $('title').text();
    const content = $('body').html();  // 使用 html() 而不是 text()
    return { title, content };
  } catch (error) {
    console.error('Error clipping web content:', error);
    throw error;
  }
}

module.exports = {
  clipWebContent
};
