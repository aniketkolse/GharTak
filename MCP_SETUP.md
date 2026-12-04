# MCP Server Setup — Firebase + GitHub

This project is now configured to connect two Model Context Protocol (MCP) servers so AI-powered development tools can access both the Firebase project and the GitHub repository.

## What was configured

| MCP server | Purpose | Transport | Config file |
|------------|---------|-----------|-------------|
| **Firebase** (`firebase-tools@latest mcp`) | Manage the Firebase project (`galvanic-portal-hpjks`), Firestore, Auth, Security Rules, etc. | stdio | `.mcp.json`, `.vscode/mcp.json` |
| **GitHub** (`@modelcontextprotocol/server-github`) | Access the GitHub repo (`aniketkolse/GharTakk`), issues, PRs, code search | stdio | `.mcp.json`, `.vscode/mcp.json` |

Both servers run locally via `npx` and use your existing credentials.

## Project state (already in place)

- **Git remote**: `https://github.com/aniketkolse/GharTakk.git` (branch `main`, up to date)
- **Firebase project**: `galvanic-portal-hpjks` (see `firebase-applet-config.json`)
- **Firestore rules**: `firestore.rules`
- **Firebase blueprint**: `firebase-blueprint.json`

No changes were needed to the Git remote — it is already connected.

## Step 1 — Authenticate with Firebase

The Firebase MCP server uses the same credentials as the Firebase CLI. Sign in once:

```bash
firebase login --no-localhost
```

Follow the browser instructions to authorize. This grants the MCP server access to your Firebase projects, including `galvanic-portal-hpjks`.

Verify the Firebase CLI is authenticated:

```bash
firebase projects:list
```

You should see `galvanic-portal-hpjks` in the list.

## Step 2 — Create a GitHub Personal Access Token

The GitHub MCP server requires a GitHub Personal Access Token (PAT).

1. Go to **GitHub Settings → Developer settings → Personal access tokens → Tokens (classic)** (or Fine-grained tokens).
2. Generate a new token with these scopes (classic): `repo`, `read:user`, `read:org` (adjust to your needs).
   - For fine-grained: repository access to `aniketkolse/GharTakk`, with read/write on Contents, Issues, Pull requests, Metadata.
3. Copy the token.

## Step 3 — Set the GitHub token as an environment variable

The MCP config references `${env:GITHUB_PERSONAL_ACCESS_TOKEN}`. Set it in your shell before launching your MCP client:

**PowerShell:**
```powershell
$env:GITHUB_PERSONAL_ACCESS_TOKEN="ghp_your_token_here"
```

**Command Prompt:**
```cmd
set GITHUB_PERSONAL_ACCESS_TOKEN=ghp_your_token_here
```

Or add it to a `.env` file in the project root (`.env` is gitignored):

```
GITHUB_PERSONAL_ACCESS_TOKEN=ghp_your_token_here
```

## Step 4 — Launch your MCP client

### Claude Code / OpenCode
The `.mcp.json` at the project root is picked up automatically. Restart the client and run:

```
/mcp list
```

You should see `firebase` and `github` listed as connected.

### VS Code / GitHub Copilot
The `.vscode/mcp.json` workspace config is used. Reload the window and check the MCP servers panel.

### Firebase Studio (`.idx/mcp.json`)
If you also want Firebase Studio access, create `.idx/mcp.json` with the same `firebase` server entry.

## Step 5 — Verify both servers are connected

Run this in your MCP client terminal:

```bash
# Firebase
firebase projects:list

# GitHub (via the MCP client's tool listing — check your client's MCP UI)
```

## Files created

- `.mcp.json` — Claude Code / OpenCode MCP client configuration
- `.vscode/mcp.json` — VS Code / GitHub Copilot workspace MCP configuration
- `MCP_SETUP.md` — this file

## Notes

- `.env` and `.env.*` are gitignored (except `.env.example`), so your GitHub token stays local.
- The Firebase MCP server is pointed at `Y:/GharTakk` via `--dir`, so it uses this project as its Firebase context.
- If you move the project, update the `--dir` path in both config files.
