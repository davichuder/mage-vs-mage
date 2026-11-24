# Share the game with GitHub and Netlify

The public repository is intended to be `davichuder/mage-vs-mage`. Connecting
it to Netlify is a separate authenticated action; these files do not connect an
account or publish a site by themselves.

## Connect once

1. Sign in to your own Netlify account. Select **Add new project** and
   **Import an existing project**, then choose **GitHub**.
2. Authorize the Netlify GitHub application for **only** `mage-vs-mage` and
   select that repository.
3. Set the production branch to `main`. Use the repository's `netlify.toml`:
   Node.js 24, build command `npm run build`, publish directory `dist`.
4. Confirm that the game and downloadable v04 rulebook may be public, then
   deploy. No environment variables, backend, deployment token or custom domain
   are needed for this game.
5. Open the resulting Netlify URL. Check both game modes, all four bot levels,
   rulebook download and small-screen layout.

## Update the game

- Create a branch from the public repository's `main` and open a pull request.
- GitHub's **Verify game** check installs dependencies without lifecycle scripts,
  checks types, runs the game tests and independent bot regressions, and builds
  the game. It has read-only repository permissions and no deployment secrets.
- Enable Netlify **Deploy Previews** for pull requests targeting `main`. A
  preview is a separate link for feedback; it does not replace production.
- Require **Verify game** to pass before merging into `main`. Once merged,
  Netlify rebuilds and updates the main site when automatic publishing is on.

The first repository upload is a deliberate bootstrap to `main`. Subsequent
changes should use pull requests and the required check, including administrator
changes. Do not use force pushes or bypass failed checks.

Hosting supports the current bot and same-screen two-player modes. It does not
add online matches between devices or saved games. The hosted game remains
available without the developer's computer running.

References: [Git deployment](https://docs.netlify.com/build/git-workflows/overview/),
[Deploy Previews](https://docs.netlify.com/deploy/deploy-types/deploy-previews/).
