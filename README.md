<div align="center">
    <h1><b>Docmost</b></h1>
    <p>
        Open-source collaborative wiki and documentation software.
        <br />
        <a href="https://docmost.com"><strong>Website</strong></a> | 
        <a href="https://docmost.com/docs"><strong>Documentation</strong></a> |
        <a href="https://twitter.com/DocmostHQ"><strong>Twitter / X</strong></a>
    </p>
</div>
<br />

## Getting started

This repository is a modified community fork with community changes from [upstream Docmost v0.99.0](https://github.com/docmost/docmost/commit/793705123521bbce4e5de9589a0a2d444921cd73). It is not affiliated with or supported by the upstream project; the upstream [documentation](https://docmost.com/docs) and [cloud version](https://docmost.com/pricing) describe the upstream product and may differ from this fork.

This checkout provides community features. Use the upstream documentation as a reference, not as a guarantee that a feature exists in this fork.

### Building from source

Use Node.js and Corepack from the repository root. The repository pins pnpm `12.21.0` and provides it locally for Nx tasks; no global pnpm installation is required.

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm run build
```

To build only the shared packages:

```sh
corepack pnpm --filter @docmost/base-formula --filter @docmost/editor-ext run build
```

### Local Docker Compose and separate staging

The sample Compose file builds this checkout as `docmost-community:local`; it never pulls the upstream Docmost image. In the repository root, set `APP_SECRET` and `POSTGRES_PASSWORD` in an ignored `.env` file or export them before running Compose. Generate separate URL-safe values (for example, run `openssl rand -hex 32` twice); do not use placeholders or change the database password after initialization without updating PostgreSQL. `APP_URL` defaults to `http://localhost:3000`; set `APP_PORT` if host port 3000 is already occupied.

Use an explicit project name to keep staging containers and named volumes separate from other installations:

```sh
docker compose -p docmost-community-staging config --quiet
docker compose -p docmost-community-staging up --build -d
```

The existing volume names and mounts are preserved, but Docker prefixes them with the project name; do not reuse a production project name for staging. The upstream release workflow is disabled on forks and cannot publish to the upstream Docker Hub namespace; fork releases require separately configuring your own registry and workflow.

Native AI provides chat, editor assistance, and accessible-page search. It is optional and runs on the server; configure an OpenAI-compatible provider or Azure OpenAI in the server environment. Compose forwards provider settings only when supplied and leaves unset values absent; keep API keys out of browser configuration. See [the server's native AI and provider configuration](apps/server/README.md#native-ai) for variables, defaults, and data-sharing considerations.

### Community integrations

- **Google sign-in:** Optionally set `COMMUNITY_GOOGLE_CLIENT_ID`, `COMMUNITY_GOOGLE_CLIENT_SECRET`, and `COMMUNITY_GOOGLE_OWNER_EMAIL` on the server only. The owner email must match a verified Google email and an existing Docmost owner account. By default, only this single configured owner can use Google sign-in; other users continue to use native sign-in when Google-only mode is disabled. Google sign-in does not provision accounts unless the optional signup flow below is enabled.
- **Public origin and proxy:** Set `APP_URL` to the exact public origin (scheme, host, and any non-default port; no path or trailing slash). Register that origin plus `/integrations/google/callback` as the Google OAuth redirect URI: for example, `https://example.com/integrations/google/callback` for `APP_URL=https://example.com`. The trusted reverse proxy must preserve `Host`, forward the public `X-Forwarded-Host` and `X-Forwarded-Proto` (`https` when TLS terminates at the proxy), and set or append `X-Forwarded-For` for the client address. Overwrite untrusted incoming forwarding headers and restrict backend access to trusted proxies. The public health endpoint is `/integrations/health`; it returns non-sensitive status.
- **Private spaces and templates:** Each user can have one private personal space per workspace; the owner is not a member of another user's personal space, and owner-scoped keys cannot read it. In native workspace settings, owners/admins can toggle **Allow personal spaces** and **Allow members to create templates** (both default to enabled). Disabling personal spaces prevents new spaces but keeps existing ones; disabling member templates prevents writers from creating or changing templates, while space admins retain that ability. Members with edit access can manage Markdown templates when enabled; readers can view them, and writers/admins can turn them into native pages.
- **Scoped keys, REST, and MCP:** Owner-scoped bearer keys support `read` (spaces, search, and page reads) and `read,write` (also page creation and updates). Send keys as `Authorization: Bearer <key>` to `/api/gateway` routes such as `/api/gateway/spaces`, `/api/gateway/search`, and `/api/gateway/pages`; `/mcp` is stateless Streamable HTTP JSON-RPC, without SSE. Only share keys with trusted clients.
- **Opt-in MCP OAuth:** Set `COMMUNITY_MCP_OAUTH_ENABLED=true` to let public native MCP clients authorize without an owner API key/PAT. Existing bearer keys and REST are unchanged. See [MCP OAuth support and limitations](apps/server/README.md#mcp-oauth).
- **Native AI:** AI chat, editor assistance, and AI-powered search are supported; workspace owners/admins can independently toggle chat, editor assistance, and search (enabled by default). `AI_DRIVER` can explicitly select `openai-compatible` or `azure` when configuring providers. The existing optional generic and Azure settings are forwarded only to the server; AI remains optional.

**Google-only sign-in:** `COMMUNITY_GOOGLE_ONLY` is optional and defaults to disabled (`false` or unset). Configure Google credentials and the exact public origin plus `/integrations/google/callback` above; with the flag still off, verify that the configured owner can sign in with Google, log out, and sign back in. Keep an existing owner/admin session open and retain host access to change configuration before enabling. Set `COMMUNITY_GOOGLE_ONLY=true` only when ready: password sign-in and password reset are disabled; other users cannot fall back to passwords. Google-only mode by itself does not add multi-user Google SSO; signup remains owner-only unless explicitly enabled as described below. To roll back, switch the flag off (`false` or unset) and recreate only the app service, using the already-built image; do not recreate the database or Redis:

```sh
docker compose -p docmost-community-staging up -d --no-deps --no-build --force-recreate docmost
```

Use your actual Compose project name in place of `docmost-community-staging`. Recreating the app applies the flag change; it does not reset data or recreate dependencies.

**Google signup:** `COMMUNITY_GOOGLE_SIGNUP` is optional and defaults to `false` (or unset); it is effective only when `COMMUNITY_GOOGLE_ONLY=true`. With signup enabled, users whose verified Google email matches an invitation can join directly. Otherwise, **Sign up with Google** creates a signup request: the owner approves or rejects it in `/settings/security`. Pending users have no access; after approval, the member is created on their next Google login, with normal default-group access (not owner privileges). Rejected users receive no access. Google's consent-screen audience and, when applicable, test-user list must permit the desired users; this setting does not grant access to users blocked by Google.

## Features

- Real-time collaboration
- Diagrams (Draw.io, Excalidraw and Mermaid)
- Spaces
- Permissions management
- Groups
- Comments
- Page history
- Search
- File attachments
- Embeds (Airtable, Loom, Miro and more)
- Translations (10+ languages)

### Screenshots

<p align="center">
<img alt="home" src="https://docmost.com/screenshots/home.png" width="70%">
<img alt="editor" src="https://docmost.com/screenshots/editor.png" width="70%">
</p>

### License

Docmost core and this fork's modifications are licensed under [GNU AGPL version 3](LICENSE), unless a file explicitly states otherwise. Existing copyright and license notices must be preserved.

If you distribute this fork or run a modified version as a network service, comply with the AGPL, including providing access to the corresponding source of the modified version to users interacting with it over the network (AGPL section 13). Keep an accessible source-offer link or equivalent notice when deploying a modified version. The upstream project is not responsible for this fork or its deployments.

### Contributing

See the [development documentation](https://docmost.com/docs/self-hosting/development)

## Thanks
Special thanks to;

<img width="100" alt="Crowdin" src="https://github.com/user-attachments/assets/a6c3d352-e41b-448d-b6cd-3fbca3109f07" />

[Crowdin](https://crowdin.com/) for providing access to their localization platform.


<img width="48" alt="Algolia-mark-square-white" src="https://github.com/user-attachments/assets/6ccad04a-9589-4965-b6a1-d5cb1f4f9e94" />

[Algolia](https://www.algolia.com/) for providing full-text search to the docs.

