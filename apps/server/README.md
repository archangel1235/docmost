<p align="center">
  <a href="http://nestjs.com/" target="blank"><img src="https://nestjs.com/img/logo-small.svg" width="200" alt="Nest Logo" /></a>
</p>

[circleci-image]: https://img.shields.io/circleci/build/github/nestjs/nest/master?token=abc123def456
[circleci-url]: https://circleci.com/gh/nestjs/nest

  <p align="center">A progressive <a href="http://nodejs.org" target="_blank">Node.js</a> framework for building efficient and scalable server-side applications.</p>
    <p align="center">
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/v/@nestjs/core.svg" alt="NPM Version" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/l/@nestjs/core.svg" alt="Package License" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/dm/@nestjs/common.svg" alt="NPM Downloads" /></a>
<a href="https://circleci.com/gh/nestjs/nest" target="_blank"><img src="https://img.shields.io/circleci/build/github/nestjs/nest/master" alt="CircleCI" /></a>
<a href="https://coveralls.io/github/nestjs/nest?branch=master" target="_blank"><img src="https://coveralls.io/repos/github/nestjs/nest/badge.svg?branch=master#9" alt="Coverage" /></a>
<a href="https://discord.gg/G7Qnnhy" target="_blank"><img src="https://img.shields.io/badge/discord-online-brightgreen.svg" alt="Discord"/></a>
<a href="https://opencollective.com/nest#backer" target="_blank"><img src="https://opencollective.com/nest/backers/badge.svg" alt="Backers on Open Collective" /></a>
<a href="https://opencollective.com/nest#sponsor" target="_blank"><img src="https://opencollective.com/nest/sponsors/badge.svg" alt="Sponsors on Open Collective" /></a>
  <a href="https://paypal.me/kamilmysliwiec" target="_blank"><img src="https://img.shields.io/badge/Donate-PayPal-ff3f59.svg"/></a>
    <a href="https://opencollective.com/nest#sponsor"  target="_blank"><img src="https://img.shields.io/badge/Support%20us-Open%20Collective-41B883.svg" alt="Support us"></a>
  <a href="https://twitter.com/nestframework" target="_blank"><img src="https://img.shields.io/twitter/follow/nestframework.svg?style=social&label=Follow"></a>
</p>
  <!--[![Backers on Open Collective](https://opencollective.com/nest/backers/badge.svg)](https://opencollective.com/nest#backer)
  [![Sponsors on Open Collective](https://opencollective.com/nest/sponsors/badge.svg)](https://opencollective.com/nest#sponsor)-->

## Description

[Nest](https://github.com/nestjs/nest) framework TypeScript starter repository.

## Native AI

The community server provides authenticated, same-origin AI at
`/integrations/ai-data/{status,options,chat,editor,search}`. `status` and
`options` support GET; `options` supports POST; `chat` supports GET, POST and
DELETE (optional `pageId`); `editor` and `search` support POST. API keys and
OAuth tokens cannot use these endpoints. Workspace owners and admins can change
the `search`, `editor`, and `chat` options; they default to enabled unless
explicitly disabled. Document access is checked for both context and history.
Search uses accessible PostgreSQL pages; embeddings are optional.

The backward-compatible POST routes `/api/ai/answers` and
`/api/ai/generate/stream` return server-sent events: optional `sources`, then
`content`, then `[DONE]`. `/api/ai/vector-cache-hint` is an authenticated
no-op returning 204; native search uses accessible PostgreSQL pages without a
vector cache. The legacy routes use the same session authentication and
workspace feature settings as the integration endpoints.

Set `AI_API_KEY`, `AI_API_URL` (OpenAI-compatible base URL, default
`https://api.openai.com/v1`), and `AI_CHAT_MODEL` (or `AI_COMPLETION_MODEL`).
`OPENAI_API_KEY` and `OPENAI_API_URL` are also accepted. `AI_EMBEDDING_MODEL`
optionally enables ranking; `AI_TIMEOUT` is in milliseconds (default `110000`).
Azure-compatible deployments may use `AZURE_OPENAI_API_KEY`,
`AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_DEPLOYMENT`, and
`AZURE_OPENAI_EMBEDDING_DEPLOYMENT` instead. Azure requires its own endpoint,
key and deployment; an incomplete Azure configuration disables native AI rather
than sending its key to OpenAI. Do not mix Azure and generic provider
credentials/URLs without explicitly selecting `AI_DRIVER=azure` (also accepted:
`azure-openai`) or `AI_DRIVER=openai-compatible` / `openai`. The `AI_*` and
`OPENAI_*` model/key/URL values belong to the generic provider; Azure uses its
own `AZURE_OPENAI_*` values. The native backend supports OpenAI-compatible
HTTP providers; use `AI_DRIVER=openai-compatible` for a custom compatible
endpoint.
Do not set these values in the browser. The provider receives prompts and
accessible source text; an administrator should select a trusted provider.
No proprietary features or entitlements are enabled.

## Google-only production login

Set `COMMUNITY_GOOGLE_ONLY=true` on the server to require the existing owner-only
Google OAuth for new logins. It defaults to `false`. Configure
`COMMUNITY_GOOGLE_CLIENT_ID`, `COMMUNITY_GOOGLE_CLIENT_SECRET` and
`COMMUNITY_GOOGLE_OWNER_EMAIL` (the workspace owner's verified Google email).
Register `${APP_URL}/integrations/google/callback` with Google and use HTTPS.
The `/integrations/health` response includes `googleOnly` and `googleConfigured`;
when enabled, missing Google configuration or provider errors never fall back to
password login. Password login, setup, registration/invitation acceptance,
password reset/verification and password changes are disabled. Existing native
sessions, session logout, API keys and MCP are unaffected. The effective SSO
policy is reported to clients without changing the stored workspace policy.

To enable Google signup requests for other users, also set
`COMMUNITY_GOOGLE_SIGNUP=true`; it has no effect unless Google-only login is
enabled. The login UI can start signup through
`/integrations/google/login?signup=1`. The configured verified owner continues
to use the existing owner login; other accounts need a verified Google email and
stable Google subject, and must be approved or invited before a native session
is issued. Pending signup redirects to `/login?google=pending` without setting
an auth cookie. `/integrations/health` reports the effective `googleSignup`
setting.

## Installation

```bash
$ npm install
```

## Running the app

```bash
# development
$ npm run start

# watch mode
$ npm run start:dev

# production mode
$ npm run start:prod
```


## Migrations

```bash
# This creates a new empty migration file named 'init'
$ npm run migration:create --name=init

# Generates 'init' migration file from existing entities to update the database schema
$ npm run migration:generate --name=init

# Runs all pending migrations to update the database schema
$ npm run migration:run

# Reverts the last executed migration
$ npm run migration:revert

# Reverts all migrations
$ npm run migration:revert

# Shows the list of executed and pending migrations
$ npm run migration:show



## Test

```bash
# unit tests
$ npm run test

# e2e tests
$ npm run test:e2e

# test coverage
$ npm run test:cov
```

## Support

Nest is an MIT-licensed open source project. It can grow thanks to the sponsors and support by the amazing backers. If you'd like to join them, please [read more here](https://docs.nestjs.com/support).

## Stay in touch

- Author - [Kamil Myśliwiec](https://kamilmysliwiec.com)
- Website - [https://nestjs.com](https://nestjs.com/)
- Twitter - [@nestframework](https://twitter.com/nestframework)

## License

Nest is [MIT licensed](LICENSE).
