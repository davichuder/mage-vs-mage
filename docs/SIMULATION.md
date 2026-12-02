# Compare bots and inspect match statistics

Match statistics observe committed engine transitions; they never parse the localized log or count speculative bot search states. The game rules, legal actions and information available to bots are unchanged.

## Statistical definitions

- A turn is one player's turn, as counted by the engine, not a pair of turns.
- Summons count creature entries onto the board. Replaying a reincarnated creature is another summon; equipment and spells are not summons.
- Own creatures destroyed count creature exits from the board, including destruction by effects and bleeding. They are not cards discarded or scrapped, and are not a claim about which player delivered the killing blow.
- Spell casts and equipment plays count committed play actions, not damage or successful effects. Scrap and cleanup discard count their own committed actions, not plays. Card usage counts committed creature, spell and equipment plays by card ID, including a later replay of a reincarnated card; attaching equipment is one equipment play. Top-five lists rank total plays per kind, with ties ordered by card ID and the number of observed player-games as denominator. These counts do not establish card strength.
- Action metrics describe counts per completed player-game and per 10 of that player's own turns. A player-game with zero own turns is excluded from the normalized distribution. If any transition was observed without its action, action counts are unavailable rather than assumed zero. Failed, limited and cancelled records remain available separately and do not contribute.
- Life and sanity are the final values for each player. Individual match summaries contain concrete values, not cross-match distributions.
- Batch distributions use completed matches only. Minimum, maximum, arithmetic mean, median, population standard deviation, and interquartile range (IQR) have their usual numeric units. Quartiles use linear interpolation at index `(n - 1) * p`. Empty samples show no estimate; one observation has zero deviation/IQR, not evidence of certainty.
- For streak distributions, n counts observed runs and each length is measured in games. The current right-edge prefix is included once; incomplete games break a run without creating a win or loss.
- Pooled mirror results have no streaks. In mixed summaries, a pooled mirror breaks a run without adding an outcome to it. The exact table splits unfiltered mirrors into starters and responders, so each streak uses only one outcome per game. Position or initiative filters keep streaks within that selection.
- Position (south/north) and initiative (started/responded) are separate dimensions. Initiative remains determined by the game's dice rules.

## Reproducible batches

Replay tests can pass an explicit ordered recipe to `simulateMatch`. Both players get that composition and are shuffled separately. The original deck fixture retains the order needed to replay historical seeds; browser batches continue using the game's default recipe.

Explicit recipes can also opt in to mythic creatures with Anclaje or Sobreestimulación. These printed effects can be chosen on a direct hit of 4–5. Anclaje limits Astral movement to one normal step in the target's next Maneuver. Sobreestimulación adds one normal step in the attacker's next Maneuver, even if the hit destroyed its target. Unsupported inventory IDs are rejected; none of the mythic creatures are added to the default recipe.

Mythic creatures with the six familiar printed effects are also available through explicit recipes. Their printed effect is the only option on a 4–5 hit, and only when it is legal for the attack type and target.

Explicit recipes can opt in to Sed de sangre and Llama purificadora. Bloodlust adds one to the first ordinary attack of the next own turn. Purifying Flame requires at least 3 remaining RES, pays 2 immediately, and heals 1 up to maximum at the start of each of the next three own turns, before Delirio and draw. Neither effect stacks; opportunity attacks do not trigger them. Hard and Very Hard retain their historical representative roll and do not yet model printed 4–5 chances.

Explicit recipes also support Guardia, Chivo expiatorio, Promesa de los Caballeros, Centro de atención and Falsa promesa. The first three react once to a positive direct hit and expire at the next own turn start; Centro intercepts eligible adjacent attackers and increases positive direct damage after defenses. Transfers do not repeat reactions or retarget effects. Falsa promesa can prevent one lethal event through the end of the next own turn: the condemned creature dies on another lethal event or at the end of its first own turn started after condemnation, even if healed. These creatures remain outside the default recipe.

Explicit recipes may include E01–E36. A creature may carry one armament of each family; attached cards remain individually identifiable when destroyed. Land movement bonuses do not change Astral movement. Vital Core and Tarasca increase maximum and current RES independently; Tarasca grows at the end of its owner's turn, up to +6. E08, E24 and E25 prevent Push, Vertigo and Bleed respectively, without preventing attack damage. E07 prevents the first eligible incoming status after equip, including spells, but not damage. E06 bypasses armor and Guard on ordinary attacks, not damage transfers. E17 is consumed to survive at 1 RES before False Promise, unless already doomed. The default recipe is unchanged.

E05, E20 and E35 offer optional attack continuations after the initial effects and death decisions resolve. When several qualify, choose one family or stop; chains do not stack. E05 grants a guaranteed second hit against the same target, then requires a roll strictly above the original with cumulative attack penalties. E20 rolls before each continuation, meets or beats the original roll and reuses that die; repeated targets lose attack power and abandoned targets cannot be revisited. E35 can attack each new legal target once, with its own ordinary roll. The opening attack must hit. A dodged follow-up spends that target but does not stop the chain while another legal, unvisited target remains. First hits on new targets can apply criticals or statuses; repeated hits cannot.

Explicit recipes also support S07–S12: remove allied Bleed or Vertigo, remove own Mage Delirium, or apply Push, Vertigo or Bleed to an eligible enemy creature. Status immunities and Push occupancy apply before the ward can be spent.

S03–S06 and S16–S18 are also opt-in. Balance heals the lower Mage bar (or both on a tie), capped at 20. Provisions draws up to two cards in deck order; it does not recycle the grave. Grave Echoes returns up to two random own-grave cards, and Veiled Hand transfers one random opposing hand card without publicly identifying it. The three selected recalls return the chosen own-grave creature, spell or equipment occurrence. C04 and M03 remain the original first two healing spells. Hard's search pays the public cost for draws and steals without inventing hidden cards.

S13–S15 and S24 are opt-in gear spells. Disarm sends the chosen enemy item to its bearer's grave; Usurp transfers it to an allied open family slot. Arsenal Swap checks both destinations before exchanging exact items. Sepulchral Forge equips a chosen item from the caster's grave. Loss of endurance bonuses settles after the complete transfer.

S20, S21, S38 and S39 temporarily weaken an enemy through the end of its next own Combat; repeated copies of the same weakening do not stack. Attack channels and terrestrial movement have a floor of one, without creating absent channels or affecting Astral movement. S25 and S26 mark a creature's next positive attack damage after defenses, respectively doubling it or halving it rounded down. Dodges and fully prevented hits preserve the marks; a ward can consume itself while reducing one damage to zero. These spells remain opt-in.

S19 reduces an enemy's effective maximum RES by up to two, to a minimum of one, then settles lethal damage. S37 adds two current and maximum RES to an ally. S27 marks an ally to borrow its target creature's printed base ATK on its next ordinary creature attack; a dodge still consumes the mark, while Mage and opportunity attacks do not. These spells are opt-in.

S34/S35 reduce the opposing Mage's health/sanity by two; S40/S41 reduce opposing matter/focus by two, and S42 reduces each resource by one. Losses floor independently at zero and require at least one affected value above zero. S36 deals two direct damage to an enemy creature using ordinary creature death and rescue rules, without attack-specific defenses or rewards. These spells are opt-in.

E13, E23 and E30 are also available in explicit recipes. Needle bypasses evasion but not reductions; Veil dodges the first ordinary hit after equip. Hiisi attempts up to four dodges each player's turn, including opportunity hits, succeeding only when its die strictly beats the attack die.

E15 (Teletransportador) rolls once per eligible terrestrial bearer when its player enters Maneuver. Rolls 1–3 leave normal movement unchanged; 4–6 grant Astral movement without an opportunity attack. The public result is used automatically, with no mode choice.

E21 (Piel de Ouroboros) lets its owner recover one exact fallen creature or attached card to hand. Other fallen cards follow their normal graveyard or reincarnation route; rescue does not trigger recovery.

E10 reflects 1 damage after its bearer survives a positive ordinary hit; E14 reflects the lethal damage only on actual death. Reflections do not repeat reactions. E28 heals its surviving bearer 1 RES after positive attack damage, including transferred damage. E33 also attacks the enemy immediately behind a primary target on the same line, using the same roll and the secondary's defenses; it applies no secondary status.

E04 and E19 restore 1 Vida or Cordura to the bearer's Mage on a direct enemy creature kill, including opportunity attacks. E11 and E22 restore the corresponding bar when their bearer dies. E32 on a kill and E36 on death restore 2 to the lower bar, or 1 to each when tied; all recovery caps at 20. Rescue is not death. E34 damages every orthogonally adjacent friendly and enemy creature by 1 on death, including cascading deaths; collateral deaths do not grant kill rewards.

Choose 30, 96 or 384 attempts per starter configuration. The ten unordered pairings include four mirrors and 16 starter configurations, totaling 480, 1,536 or 6,144 attempts. A distinct selected pair has twice the chosen number; a mirror has the chosen number. Failures consume attempts. Pairings are interleaved and opposing starters reuse a seed. The naturally rolled starting seat receives the requested starter policy; no initiative rolls are replaced. Game randomness and policy randomness use separate seeded streams; the same inputs reproduce the same policy/engine outcomes, not necessarily the same dice sequence after different choices.

Win rates divide wins by completed observations in the selected bot/opponent/position/initiative filter. Failed, action-limited and cancelled games are displayed separately, never counted as draws or losses. Both bots observe a mirror matchup, so filter a position to obtain one observation per game in that case. Streaks follow scheduled game order within the selected filter and reset at a failure/interruption. Cumulative win-rate evolution excludes incomplete outcomes.

Simulation calls the actual selected policy without the interactive Very Hard worker's Hard fallback. Each game is capped at 10,000 actions. Simulation yields between small action groups; the browser integration runs it off the main thread and retains partial results when stopped. Large Very Hard runs may be expensive: start with 30 before committing to 384. Results are local/in-memory, not a shared or persistent leaderboard.
