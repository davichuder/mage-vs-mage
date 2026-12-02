# Mage vs. Mage

A browser-based card and board game for local play. Play against a bot or share
one screen with a second player. Online matches between devices are not included.

## Play locally

Requires Node.js 24 or newer and npm:

```sh
npm ci --ignore-scripts
npm run dev
```

Open the URL printed by Vite, normally http://127.0.0.1:5173. Choose **Jugar
contra el bot** or **Dos jugadores · misma pantalla**. Bot levels are **Fácil**,
**Medio**, **Difícil** and **Muy difícil**. The strategic bots use their own hand
and public information, never the opponent's hidden cards or future dice.

The current rules are available inside the game and in the
[current rules reference](docs/REGLAMENTO.md) and the [current v05 rulebook](docs/Mage_vs_Mage_Reglamento_v05.docx). The [v04 document](docs/Mage_vs_Mage_GDD_MVP_local_v04.docx) is historical.

## Verify changes

```sh
npm run check
npm test
node --test tests/independent-very-hard.test.mjs
node --test tests/publication-config.test.mjs
npm run build
```

The production output is `dist/`. Browser probes under `tests/` require a
Playwright host and a running local server; they are not part of the Node tests.

## Share with a link

Follow [the Netlify setup guide](docs/NETLIFY.md). Native Git integration builds
pull-request previews and publishes merged changes from `main` after setup.
GitHub's **Verify game** check runs types, tests and the build. Account linking
and required merge checks must be configured separately; the files alone do not
activate them. The public build intentionally includes the downloadable rulebook.
