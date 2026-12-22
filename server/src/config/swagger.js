const fs = require('fs');
const path = require('path');
const swaggerUi = require('swagger-ui-express');
const YAML = require('yamljs');

const OPENAPI_PATH = path.resolve(__dirname, '../../docs/openapi.yaml');

// Explicit require.resolve calls let serverless bundlers (e.g. Vercel NFT)
// trace and include Swagger UI's static assets instead of dropping them.
const SWAGGER_ASSETS = [
  {
    route: '/swagger-ui.css',
    file: require.resolve('swagger-ui-dist/swagger-ui.css'),
    contentType: 'text/css; charset=utf-8',
  },
  {
    route: '/swagger-ui-bundle.js',
    file: require.resolve('swagger-ui-dist/swagger-ui-bundle.js'),
    contentType: 'application/javascript; charset=utf-8',
  },
  {
    route: '/swagger-ui-standalone-preset.js',
    file: require.resolve('swagger-ui-dist/swagger-ui-standalone-preset.js'),
    contentType: 'application/javascript; charset=utf-8',
  },
  {
    route: '/favicon-32x32.png',
    file: require.resolve('swagger-ui-dist/favicon-32x32.png'),
    contentType: 'image/png',
  },
  {
    route: '/favicon-16x16.png',
    file: require.resolve('swagger-ui-dist/favicon-16x16.png'),
    contentType: 'image/png',
  },
];

function loadOpenApiSpec() {
  if (!fs.existsSync(OPENAPI_PATH)) {
    return null;
  }
  try {
    return YAML.load(OPENAPI_PATH);
  } catch (err) {
    console.warn(`[swagger] Failed to parse ${OPENAPI_PATH}:`, err.message);
    return null;
  }
}

function setupSwagger(app) {
  app.get('/api-docs.json', (req, res) => {
    const spec = loadOpenApiSpec();
    if (!spec) {
      return res.status(404).json({
        error: {
          message: 'OpenAPI specification has not been generated yet.',
          code: 'SPEC_NOT_FOUND',
        },
      });
    }
    return res.json(spec);
  });

  const initialSpec = loadOpenApiSpec();
  if (initialSpec) {
    // Ensure relative asset URLs (./swagger-ui.css, etc.) resolve under /api-docs/
    app.get('/api-docs', (req, res, next) => {
      if (req.originalUrl.split('?')[0] === '/api-docs') {
        return res.redirect(301, '/api-docs/');
      }
      return next();
    });

    for (const asset of SWAGGER_ASSETS) {
      app.get(`/api-docs${asset.route}`, (_req, res) => {
        res.setHeader('Content-Type', asset.contentType);
        res.sendFile(asset.file);
      });
    }

    app.use(
      '/api-docs',
      swaggerUi.serve,
      swaggerUi.setup(initialSpec, {
        customSiteTitle: 'Anti Reddit Clone API Docs',
        swaggerOptions: {
          persistAuthorization: true,
        },
      })
    );
    return true;
  }

  app.get('/api-docs', (req, res) => {
    return res.status(200).json({
      message: 'API docs will be available once server/docs/openapi.yaml is created.',
      specUrl: '/api-docs.json',
    });
  });

  return false;
}

module.exports = { setupSwagger, loadOpenApiSpec, OPENAPI_PATH };
