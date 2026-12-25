# React + TypeScript + Vite

## Community AI

The native AI chat, document pane, editor actions, search answers and workspace
settings use the Docmost server's same-origin `/integrations/ai-data` endpoints.
Vite proxies this route alongside `/api` to `APP_URL` during development; no
separate client-side gateway or credentials are required. The server enforces
authentication, workspace options and document access. Document chat history is
scoped to the resolved page ID. Editor actions preview generated Markdown and
replace only the unchanged selected text after explicit confirmation.

Native integration endpoints also use unwrapped same-origin JSON:

- `GET /integrations/health` reports `googleConfigured`, `googleOnly` and `googleSignup` (default off); `/integrations/google/login` starts Google sign-in and `?signup=1` requests access. `POST /api/workspace/public` reports effective `enforceSso`; when Google-only is enabled, password sign-in, recovery and alternative signup forms are unavailable. Owner-only `GET /integrations/google/requests` returns `{items}`; `POST /integrations/google/requests/:id/approve` and `/reject` take `{}` and return `{ok:true}`.
- `GET/POST /integrations/workspace-options` reads or updates one boolean (`personal` or `templates`) and reports `canManage`.
- `GET/POST /integrations/personal-space` returns `space`, optional `suggestedName` and `enabled`; creation accepts `{name}`.
- `/integrations/template-data` supports list/create, `/{id}` read/update/delete, and `/{id}/use` to create a page. Lists return `{items,spaces,enabled}`.
- Owner-only `/integrations/keys` lists raw key metadata or creates a key (`{name,scopes}`); `/integrations/keys/revoke` accepts `{name}`. The MCP endpoint is `/mcp`.

Legacy integration UI paths remain native SPA routes; Vite proxies only backend endpoints and `/mcp`, not the SPA routes. The [community fork source (AGPL)](https://github.com/archangel1235/docmost/tree/community-v0.98.2) is linked in the app.

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react/README.md) uses [Babel](https://babeljs.io/) for Fast Refresh
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react-swc) uses [SWC](https://swc.rs/) for Fast Refresh

## Expanding the ESLint configuration

If you are developing a production application, we recommend updating the configuration to enable type aware lint rules:

- Configure the top-level `parserOptions` property like this:

```js
   parserOptions: {
    ecmaVersion: 'latest',
    sourceType: 'module',
    project: ['./tsconfig.json', './tsconfig.node.json'],
    tsconfigRootDir: __dirname,
   },
```

- Replace `plugin:@typescript-eslint/recommended` to `plugin:@typescript-eslint/recommended-type-checked` or `plugin:@typescript-eslint/strict-type-checked`
- Optionally add `plugin:@typescript-eslint/stylistic-type-checked`
- Install [eslint-plugin-react](https://github.com/jsx-eslint/eslint-plugin-react) and add `plugin:react/recommended` & `plugin:react/jsx-runtime` to the `extends` list
