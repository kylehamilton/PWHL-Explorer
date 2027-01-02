# Executive summary

PWHL Explorer version 6, January 1, 2027

## The short version

Version 5 was careful work: every published score could be reproduced exactly, the data agree with the league's final scores, and the main win model never saw the future. But several of its tests were not true forecasts, and it claimed more than its data can show. Version 6 fixes both, keeps the simple models that held up, and adds the pages fans were missing.

**The main finding: no win model has been shown to beat the simplest guess, the usual share of games that home teams win.** That includes the four on the site and the six others tested. With 173 test games, a good model cannot be told from a lucky one. The site now says so.

## What was wrong, and is fixed

| Finding | Why it mattered |
|---|---|
| Expected goals used in forecasts had seen later games (A-01) | Backtests of three models were not real forecasts. The effect was small, and the default win odds were not affected |
| A missing shot type gave away the result (A-02) | The feed leaves the type out more often for goals, so the xG model was partly reading the answer. Fixing it makes the published score slightly worse (0.2541 to 0.2544) and honest |
| Saved odds could change after a game began (A-03), and there was no permanent log (A-04) | The track record could not be fully trusted. Odds now lock at the start, and every forecast is logged |
| Odds worked out later were mixed with odds published before games (A-05) | They are now shown apart |
| Baselines and one standings test used later results (A-06, A-07) | Comparisons were not fair |
| "Puck speed" is not puck speed (A-10) | Renamed and explained. Nothing in the feed tracks the puck |
| The win regression knew who dressed (A-22) | No measurable effect, but real forecasts cannot know this |

All 22 findings, with evidence, are in the [technical audit](TECHNICAL_AUDIT.md).

## What was tested

| Question | Tested | Decision |
|---|---|---|
| Will this shot score? | 13 models and 6 averages: ridge, elastic net, splines, additive surfaces, boosted trees and more | **Keep ridge regression.** No single model was clearly better. Averages passed the rule, but only thanks to one season. This was a judgment call |
| Who will win? | 10 models, including Bradley-Terry, attack and defense, and state space | **Keep Elo.** Nothing was clearly better |
| What will the score be? | Poisson, negative binomial, Conway–Maxwell–Poisson, bivariate Poisson | **Poisson**, with the observed share of ties |
| How many points will she get? | 6 approaches, on 1,087 past projections | **New default: a pool of two models.** It beat the old one by 0.041 points of CRPS (0.006 to 0.077) |
| Who is winning right now? | 5 approaches | **New:** goals still to come, by score and clock |

The rule for choosing a default was written before the tests. Details are in the [model comparison](MODEL_COMPARISON.md) and its [CSV file](model_comparison.csv).

## What is new for readers

- A page for every game to come: win odds, how it could end, likely scores and what is at stake
- A win probability chart for every finished game
- The chance of every finishing place, power rankings with ranges, and a What if tool
- Team comparison, recent form, milestones, and how much of a hot streak luck could explain
- A home page that shows the latest game date, leading goalies, the biggest moves in playoff odds and the games that matter most

Screenshots are in the [website review](UX_REVIEW.md).

## What was not built, and why

**Adjusted plus-minus, wins above replacement and defensive ratings.** The feed lists who was on the ice only for goals, and those lists are complete for just 51% to 60% of them. Numbers built on that would look precise and be wrong.

## What to be careful about

1. **No forecast has been graded yet.** The log starts with this version. Every score here comes from past games, and some of those games helped shape the models.
2. **Keeping the xG model was a judgment call.** An average of three models scored 0.0007 better in log loss (0.0001 to 0.0013), which the rule would have allowed. The regression was kept because readers can check it by hand, every goalie and finishing number rests on it, and all of the gain came from 2025-26.
3. **The new projection default passed narrowly** (0.041 against a bar of 0.040), and was clearly better in 2024-25 only. So it has the same weakness as the xG average, and following the rule in one case and not the other is open to challenge. [The comparison](MODEL_COMPARISON.md) gives the reasons.
4. **The in-game model gives home teams too little** in the middle of its range. Teams given 65% won 75%.
5. **24 of the 140 games left are far from the home team's rink**, and most models still give them the full home edge.
6. **Two rules were not confirmed from an official source:** the 2026-27 home-ice pattern in a playoff series, and the league's tiebreaker list.
7. **Most papers in the literature review were read as abstracts only.** Each is marked.
8. **The GitHub workflow has not been run**, because nothing was published.
9. **No fan or screen-reader user has tried the new pages.**

## What to do next

1. Publish, and check that the first automatic run works.
2. Ask the league for its tiebreakers and home-ice pattern.
3. At the end of the season, grade the forecast log with the rule in the model comparison, and test the xG average again.
4. Look for a daily source of confirmed starting goalies. It is the input most likely to improve the odds.

The full list is in the [roadmap](ROADMAP.md).
