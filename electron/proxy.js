const express = require('express');
const cors = require('cors');
const { createProxyMiddleware } = require('http-proxy-middleware');

class ProxyServer {
  constructor() {
    this.server = null;
    this.app = express();
    this.currentConfig = null;
  }

  async start(port = 3000) {
    if (this.server) {
      return;
    }

    this.app.use(express.json());

    this.app.use(cors({
      origin: ['http://localhost:5173', 'file://*'],
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'x-stainless-os',
        'x-stainless-arch',
        'x-stainless-lang',
        'x-stainless-runtime',
        'x-stainless-runtime-version',
        'x-stainless-package-version',
        'x-stainless-helper-method',
        'x-stainless-async',
        'x-stainless-stream',
        'x-stainless-retry-count',
        'x-stainless-timeout',
        'x-stainless-max-retries',
        'x-stainless-idempotency-key',
        'openai-organization',
        'openai-ephemeral-user-id',
        'openai-conversation-id',
        'accept',
        'accept-encoding',
        'accept-language',
        'connection',
        'content-length',
        'host',
        'origin',
        'referer',
        'user-agent',
        'sec-ch-ua',
        'sec-ch-ua-mobile',
        'sec-ch-ua-platform',
        'sec-fetch-dest',
        'sec-fetch-mode',
        'sec-fetch-site'
      ],
      exposedHeaders: [
        'content-type',
        'content-length',
        'connection',
        'access-control-allow-origin',
        'access-control-allow-methods',
        'access-control-allow-headers',
        'access-control-allow-credentials',
        'openai-organization',
        'openai-processing-ms',
        'openai-version',
        'x-request-id',
        'x-ratelimit-limit-requests',
        'x-ratelimit-limit-tokens',
        'x-ratelimit-remaining-requests',
        'x-ratelimit-remaining-tokens',
        'x-ratelimit-reset-requests',
        'x-ratelimit-reset-tokens'
      ],
      credentials: true,
      maxAge: 86400
    }));

    this.app.options('*', cors());

    this.app.use('/v1', (req, res, next) => {
      if (!this.currentConfig) {
        return res.status(500).json({ error: 'Proxy configuration not set' });
      }

      const proxyMiddleware = createProxyMiddleware({
        target: this.currentConfig.baseURL || 'https://api.openai.com',
        changeOrigin: true,
        pathRewrite: {
          '^/v1': '/v1',
        },
        onProxyReq: (proxyReq, req) => {
          proxyReq.removeHeader('Authorization');
          
          const apiKey = this.currentConfig.apiKey;
          if (apiKey) {
            proxyReq.setHeader('Authorization', `Bearer ${apiKey.trim()}`);
          }

          if (req.method === 'POST' && req.body) {
            const bodyData = JSON.stringify(req.body);
            proxyReq.setHeader('Content-Length', Buffer.byteLength(bodyData));
            proxyReq.write(bodyData);
          }
        },
        onProxyRes: (proxyRes, req, res) => {
          console.log('Proxy response status:', proxyRes.statusCode);
          console.log('Proxy response headers:', proxyRes.headers);
          
          proxyRes.headers['Access-Control-Allow-Origin'] = req.headers.origin || '*';
          proxyRes.headers['Access-Control-Allow-Credentials'] = 'true';
        },
        onError: (err, req, res) => {
          console.error('Proxy Error:', err);
          res.status(500).json({ 
            error: 'Proxy Error', 
            message: err.message,
            details: err.stack 
          });
        }
      });

      return proxyMiddleware(req, res, next);
    });

    return new Promise((resolve, reject) => {
      this.server = this.app.listen(port, () => {
        console.log(`Proxy server running on port ${port}`);
        resolve(port);
      });

      this.server.on('error', (error) => {
        console.error('Failed to start proxy server:', error);
        reject(error);
      });
    });
  }

  updateConfig(config) {
    if (!config.apiKey) {
      console.error('API key is missing in proxy configuration');
      return;
    }

    this.currentConfig = {
      ...config,
      apiKey: config.apiKey.trim(),
      baseURL: (config.baseURL || 'https://api.openai.com').trim()
    };

    console.log('Proxy configuration updated:', {
      baseURL: this.currentConfig.baseURL,
      hasApiKey: !!this.currentConfig.apiKey,
      apiKeyLength: this.currentConfig.apiKey.length
    });
  }

  stop() {
    if (this.server) {
      this.server.close();
      this.server = null;
      this.currentConfig = null;
      console.log('Proxy server stopped');
    }
  }
}

module.exports = new ProxyServer();
