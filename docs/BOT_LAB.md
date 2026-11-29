# Compare bots in the laboratory

Open `/lab.html`, choose all matchups or two policies, a batch size and a seed, then start. Cancel keeps processed outcomes and the latest available snapshot of the interrupted match. Results exist only until the page is reloaded.

With 30 attempts per starting configuration, all 16 configurations total 480 attempts. A selected distinct pair runs 60; a mirror runs 30. The corresponding all-pair totals for 96 and 384 are 1,536 and 6,144. Failures consume attempts; they are not retried.

The matrix shows row-bot wins and completed player-observation counts; select a cell or use the matchup selector to open one comparison. Mirrors pool both players, so a completed decisive mirror contributes one win in two observations; that 50% does not measure starting advantage. Use General, Comienza A or Comienza B to compare actual starters. Advanced South/North filters refer to A's seat and can be combined with the starter view.

The cumulative line uses ordered completed outcomes. Choose a metric for paired boxplots and histograms; open the exact table for distribution summaries and streaks. Card usage and action counts describe plays, not effectiveness. Incomplete games are listed separately with their seeds and reasons. See [simulation definitions](SIMULATION.md) before drawing conclusions; paired seeds are correlated and small differences are not proof of skill.

The worker runs one match at a time and posts each result before starting the next. Cancellation waits for the worker's final acknowledgement, preserving results already queued and the interrupted match's latest available snapshot. A worker error or inactivity timeout stops the run without discarding earlier received results. Start with 30 games: more expensive policies can take substantial time.
