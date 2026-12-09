# Observe a bot duel

Choose **Observar bots** on the start screen, select a difficulty for each side, and start the duel. Both hands and deck orders remain private. The public board, dice results and chronicle remain visible.

Use the icon buttons **Paso anterior**, **Pausar** / **Reanudar** and **Paso siguiente** to control playback; hover for their descriptions. Going back pauses the duel and displays earlier committed actions without changing their results. Play from there to replay them in order; at the current point the duel continues normally. While paused, **Paso siguiente** advances one recorded or live action, including a reaction or an automatic phase transition. The automatic cleanup-to-end-turn transition is neutral: it does not consume the step, which continues to the bot's end-turn action. Bots wait briefly at end-turn before advancing. The speed slider offers x0.25, x0.5, x1, x2, x3 and x4, with the selected multiplier shown beside it. The default x1 uses a 500 ms delay; the other positions divide that baseline by the selected multiplier. Changes apply to the next automatic delay scheduled, without changing a delay already in progress. Changing speed while paused does not advance the duel. Dice are recorded in the public chronicle without interrupting spectator playback.

Very Hard uses the same isolated worker and legal-action validation as the ordinary bot opponent. If the worker fails or times out, the interface reports that Hard was used for that decision. Restarting cancels the pending worker.

In an unfinished duel, **Salir** or the game logo opens a confirmation and suspends bot decisions. Choose **Seguir jugando** or press Escape to keep playing; a spectator duel that was already paused stays paused. **Abandonar partida** returns to the start screen without saving. In the result dialog, **Salir** returns to the start screen without confirmation.

All match modes show an individual result: winner, total turns, actual initiative winner, final health and sanity, summoned creatures and each player's own creatures destroyed. Counts follow committed transitions, not speculative bot searches. Batch distributions belong to the separate bot laboratory.

## Control regression probe

Use an existing Playwright driver and page; no installation is needed. Import `probe` from `tests/spectator-controls.probe.mjs` and run `await probe(page, origin)` against the candidate. The origin must serve that version. The seeded probe checks the slider, scheduled delays, paused and keyboard behavior, responsive width, and connected identity and focus across live updates. It is a driver helper, not a Node test-glob test.
