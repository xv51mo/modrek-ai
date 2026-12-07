# MODREK external tools

21 requested entries; not all are installable packages. No tool is automatically launched or charged to a provider. The installer runs only on an explicit confirmed command/task. It is intended for a disposable development environment without production credentials. Upstream packages execute installation code; review and pin versions in production.

Codespaces: Command Palette → Tasks: Run Task → MODREK: install light (may use quota). Other tasks install media, voice, agents, cli, or all. All includes large downloads; do not use until quota and disk are checked.

```
node tools/install.mjs list
node tools/install.mjs codex
node tools/install.mjs codex --confirm
node tools/install.mjs light --confirm
```

npm packages installed in .modrek-tools/<id>/node_modules; Python packages in isolated virtual environments. Source-only entries are shallow-cloned, not built. Claude Code: use official native installer after review (npm deprecated); xAI: API setup only. OpenHands uses existing Docker build script. Piper original repository archived; maintained package uses its current upstream. Remotion licensing, Fish Speech terms, Dify conditions, voice model rights and model/provider charges must be reviewed. Chatterbox and Coqui may need a compatible Python/GPU environment; no weights downloaded explicitly. None of the newly listed SDKs or CLIs is yet wired into the chat or tested end-to-end. See catalog.json and local receipts for actual installation results.