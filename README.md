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

This repository is a modified community fork based on [upstream Docmost](https://github.com/docmost/docmost) `v0.98.2`. It is not affiliated with or supported by the upstream project; the upstream [documentation](https://docmost.com/docs) and [cloud version](https://docmost.com/pricing) describe the upstream product and may differ from this fork.

This checkout excludes the proprietary Docmost Enterprise Edition; its features are not provided here. Use the upstream documentation as a reference, not as a guarantee that a feature exists in this fork.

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

Docmost core and this fork's modifications are licensed under [GNU AGPL version 3](LICENSE), unless a file explicitly states otherwise. Existing copyright and license notices must be preserved. The upstream Docmost Enterprise Edition is separately licensed and is not included in this fork.

If you distribute this fork or run a modified version as a network service, comply with the AGPL, including providing access to the corresponding source of the modified version to users interacting with it over the network (AGPL section 13). Keep an accessible source-offer link or equivalent notice when deploying a modified version. The upstream project is not responsible for this fork or its deployments.

### Contributing

See the [development documentation](https://docmost.com/docs/self-hosting/development)

## Thanks
Special thanks to;

<img width="100" alt="Crowdin" src="https://github.com/user-attachments/assets/a6c3d352-e41b-448d-b6cd-3fbca3109f07" />

[Crowdin](https://crowdin.com/) for providing access to their localization platform.


<img width="48" alt="Algolia-mark-square-white" src="https://github.com/user-attachments/assets/6ccad04a-9589-4965-b6a1-d5cb1f4f9e94" />

[Algolia](https://www.algolia.com/) for providing full-text search to the docs.

