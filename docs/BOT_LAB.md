# Compare bots in the laboratory

Open `/lab.html`, choose all matchups or two policies, a batch size and a seed, then start. The latest batch is saved in this browser. An interrupted current-engine batch can be continued manually; cancellation keeps the committed partial results and cannot be resumed. Clearing or replacing a batch requires confirmation.

With 30 attempts per starting configuration, all 25 configurations total 750 attempts. A selected distinct pair runs 60; a mirror runs 30. The corresponding all-pair totals for 97, 385 and 9,604 are 2,425, 9,625 and 240,100. Failures consume attempts; they are not retried.

The matrix shows wins by the actual starter, with completed-game counts and Wilson 95% intervals; select a cell or use the matchup selector to open one comparison. The General view hides and resets the starter and seat filters. In a matchup, use Ambas, Comienza A or Comienza B; advanced South/North filters refer to A's seat and can be combined with the starter view.

The cumulative line uses ordered completed outcomes; in General it follows actual starters. General counts duration once per completed game and other measures per player. The report shows all 13 measures with mean, boxplot and histogram, plus the trend; the exact table contains distribution summaries and matchup streaks. Card usage and action counts describe plays, not effectiveness. Incomplete games are listed separately with their seeds and reasons. See [simulation definitions](SIMULATION.md) before drawing conclusions; paired seeds are correlated and small differences are not proof of skill.

Focused verification: `node --test --test-reporter=dot src/game/lab-data.test.ts src/game/simulation.test.ts tests/independent-lab-followup.test.mjs` covers actual-starter pooling and one duration observation per completed game. Browser and production-build verification are separate.

General card usage combines completed players and shows up to ten observed cards per kind. The browser probe `tests/lab-charts.probe.mjs` checks that chart hosts and expanded distributions survive streaming updates.

Automatic parallelism uses half the reported logical processors (at least one); the selector permits one through the reported count. Workers execute matches in parallel but save and publish results in planned index order, with a bounded uncommitted window. Cancellation keeps the committed prefix, not later buffered results. A worker error or inactivity timeout leaves the last checkpoint available. Timing excludes time between active segments; ETA uses attempts in the current segment and rates count completed games only. Start with 30 games: more expensive policies can take substantial time.

Saved results from an incompatible engine revision remain visible, but block both **Iniciar simulación** and **Continuar**. They are never deleted automatically: confirm **Limpiar resultados** manually before starting another batch. A pending revision 7 batch is compatible and can be resumed. IndexedDB stores only the latest batch and a cross-tab lock protects writes. The simulation revision is independent of the database schema version and must be bumped before changing simulation rules, roster, planner or bot policy.

If browser storage cannot be read, or cross-tab locks are unavailable, a fresh run can proceed in memory only without changing an existing compatible checkpoint. Its results are marked **sin guardar**, cannot be resumed, and disappear on reload. Incompatible saves still block fresh starts and resumes. A busy lock or failed write never switches to memory-only execution.
