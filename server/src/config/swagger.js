const fs = require('fs');
const path = require('path');
const swaggerUi = require('swagger-ui-express');
const YAML = require('yamljs');

const OPENAPI_PATH = path.resolve(__dirname, '../../docs/openapi.yaml');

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
