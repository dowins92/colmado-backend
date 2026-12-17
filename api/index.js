// Colmado en la nube como función de Vercel: la misma app de Nest (compilada en dist/ con «nest build»),
// creada una sola vez por instancia y reutilizada entre peticiones.
require('dotenv/config');
const express = require('express');
const { NestFactory } = require('@nestjs/core');
const { ExpressAdapter } = require('@nestjs/platform-express');
const { AppModule } = require('../dist/app.module');
const { configureApp } = require('../dist/app.factory');

let ready;

function boot() {
  if (!ready) {
    ready = (async () => {
      const server = express();
      const app = await NestFactory.create(AppModule, new ExpressAdapter(server), { logger: ['error', 'warn', 'log'] });
      configureApp(app);
      await app.init();
      return server;
    })().catch((e) => {
      ready = undefined;
      throw e;
    });
  }
  return ready;
}

module.exports = async (req, res) => {
  const server = await boot();
  server(req, res);
};
