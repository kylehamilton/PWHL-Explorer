# Literature review

Reviewed January 1, 2027. Bibliography: [references.bib](references.bib).

## How to read this review

**What was checked.** Every DOI below was resolved against the Crossref or arXiv record, which gave the title, authors, year, volume and pages. Abstracts came from OpenAlex or the publisher's page.

**What was not checked.** Most of these papers are behind paywalls, so for most of them only the abstract was read. The "Read" column says which:

- **Full**: the article text was read.
- **Part**: some of the text was read.
- **Abstract**: only the abstract was read. Nothing here judges the methods beyond what the abstract says.
- **Record**: only the bibliographic record was available, with no abstract.

"Not stated" means that the part read does not say. It does not mean that the paper leaves it out.

**Where the search looked.** Crossref, OpenAlex, arXiv, PubMed, the MIT Sloan site, the Linköping Hockey Analytics Conference and the web. Google Scholar and subscription databases were not searched directly.

## Main conclusions

1. **Almost nothing has been published on predicting women's professional hockey.** The review found one peer-reviewed paper with PWHL shot data, and one openly documented PWHL expected goals model (technical documentation, not peer reviewed). Every prediction method used here was first developed for men's leagues or other sports.
2. **NHL numbers should not be carried over.** In the one direct comparison (1), goals per 1,000 unblocked attempts were 70.4 in the NHL and 52.1 in the PWHL. High-slot shooting was 11.8% against 5.5%. A conference abstract (2) reports a third-party model that expected 179.4 goals where 126 were scored. So every coefficient on this site is fitted to PWHL data, and only model *forms* are borrowed.
3. **Hockey results are close to random, and this league has few of them.** Lopez and others (9) compare four North American leagues on this question. In our own tests, separating two models that differ by 0.005 in log loss would take roughly 600 to 4,300 games, depending on the pair. We have 173 test games.
4. **Goals in this league look Poisson.** The literature offers bivariate, inflated, negative binomial and Conway–Maxwell–Poisson models (13, 14, 20). Our data give no sign that they are needed: dispersion is 1.01, and home and away scores are nearly uncorrelated (−0.03). See [MODEL_COMPARISON.md](MODEL_COMPARISON.md).
5. **Finishing and goaltending skill are easy to overstate.** Work on soccer (26) and on NHL shootouts (8) both warn that goals above expected is noisy and biased. Here, one season says little about the next for skaters (r = 0.10), and there are too few goalies to tell. The site now shows what luck alone would give beside every such number.
6. **Player impact ratings need data this league does not publish.** RAPM and its relatives (3, 4, 5, 6) need to know who was on the ice, all the time. The PWHL feed lists on-ice players for goals only, and leaves some out. These methods are deferred, not approximated.

## Evidence table, part 1: what was studied

| # | Publication | Year | Link | Status | Read | League and data | Sample | Outcome | Approach |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Csiernik, Cavell, Nauboris, Wattie. A comparison of shot selection and goal scoring between collegiate and professional women's and men's ice hockey. *Front. Sports Act. Living* 7 | 2025 | [doi](https://doi.org/10.3389/fspor.2025.1648099) | Peer reviewed | Full | OUA women 2023–25, PWHL 2023–24, NHL 2023–24 | 192 OUA, 192 NHL and 72 PWHL games; 14,078, 15,930 and 6,088 unblocked attempts | Which league a team-game came from | Multinomial logistic regression on shots in nine zones |
| 2 | Csiernik, Wattie. Trained on what? A case study on the misapplication of machine learning in women's ice hockey. *J. Exercise, Movement, and Sport* 56(1) | 2025 | [page](https://www.scapps.org/jems/index.php/1/en/article/view/3670) | Refereed conference abstract | Abstract | OUA women 2023–24 | Over 14,000 unblocked attempts | Goals, from two xG models | xG model type not stated |
| 3 | Macdonald. A regression-based adjusted plus-minus statistic for NHL players. *JQAS* 7(3) | 2011 | [doi](https://doi.org/10.2202/1559-0410.1284) | Peer reviewed | Abstract | NHL | Not stated | Goals for and against | Least squares adjusted plus-minus |
| 4 | Macdonald. Adjusted plus-minus using ridge regression with goals, shots, Fenwick, and Corsi. *JQAS* 8(3) | 2012 | [doi](https://doi.org/10.1515/1559-0410.1447) | Peer reviewed | Abstract | NHL | Not stated | Goals, shots and attempts | Ridge regression |
| 5 | Gramacy, Jensen, Taddy. Estimating player contribution in hockey with regularized logistic regression. *JQAS* 9(1):97–111 | 2013 | [doi](https://doi.org/10.1515/jqas-2012-0001) | Peer reviewed | Abstract | NHL | Not stated | Which team scored each goal | Penalized and Bayesian logistic regression |
| 6 | Thomas, Ventura, Jensen, Ma. Competing process hazard function models for player ratings in ice hockey. *Ann. Appl. Stat.* 7(3):1497–1524 | 2013 | [doi](https://doi.org/10.1214/13-aoas646) | Peer reviewed | Abstract | NHL | Not stated | Scoring rates while players are on the ice | Two competing hazards with shrinkage |
| 7 | Macdonald, Lennon, Sturdivant. Evaluating NHL goalies, skaters, and teams using weighted shots | 2012 | [arXiv](https://arxiv.org/abs/1205.1746) | Preprint | Abstract | NHL | Not stated | Goals, from weighted shots | Logistic regression for shot weights |
| 8 | Lopez, Schuckers. Predicting coin flips: … the NHL's shoot-out. *J. Sports Sci.* 35(9):888–897 | 2016 | [doi](https://doi.org/10.1080/02640414.2016.1198046) | Peer reviewed | Abstract | NHL since 2005–06 | Not stated | Shootout attempts | Mixed and Bayesian hierarchical models |
| 9 | Lopez, Matthews, Baumer. How often does the best team win? *Ann. Appl. Stat.* 12(4):2483–2516 | 2018 | [doi](https://doi.org/10.1214/18-aoas1165) | Peer reviewed | Abstract | NFL, NHL, NBA, MLB | About a decade in each | Team strength, from betting odds | Bayesian state space |
| 10 | Sadeghkhani, Ahmed. A Bayesian approach to predict the number of goals in hockey. *Stats* 2(2):228–238 | 2019 | [doi](https://doi.org/10.3390/stats2020017) | Peer reviewed | Full | NHL | One worked example | Goals in a game | Bayesian count model with informative priors |
| 11 | Buttrey, Washburn, Price. Estimating NHL scoring rates. *JQAS* 7(3) | 2011 | [doi](https://doi.org/10.2202/1559-0410.1334) | Peer reviewed | Abstract | NHL 2008–09 | All games of a season | Goal rates | Poisson process by teams, home ice and manpower |
| 12 | Buttrey. Beating the market betting on NHL hockey games. *JQAS* 12(2):87–98 | 2016 | [doi](https://doi.org/10.1515/jqas-2015-0003) | Peer reviewed | Abstract | NHL | Not stated | Game winner | Goal and penalty rates in a Markov-type simulation |
| 13 | Marek, Šedivá, Ťoupal. Modeling and prediction of ice hockey match results. *JQAS* 10(3) | 2014 | [doi](https://doi.org/10.1515/jqas-2013-0129) | Peer reviewed | Abstract | Czech top league 1999–2012 | 13 years | Scores | Bivariate Poisson variants |
| 14 | Karlis, Ntzoufras. Analysis of sports data by using bivariate Poisson models. *JRSS D* 52(3):381–393 | 2003 | [doi](https://doi.org/10.1111/1467-9884.00366) | Peer reviewed | Abstract | Football and other sports | Not stated | Scores | Bivariate Poisson, with extra draws |
| 15 | Karlis, Ntzoufras. Bayesian modelling of football outcomes: … Skellam's distribution. *IMA J. Manag. Math.* 20(2):133–145 | 2008 | [doi](https://doi.org/10.1093/imaman/dpn026) | Peer reviewed | Abstract | Premier League 2006–07 | One season | Goal difference | Bayesian Skellam |
| 16 | Dixon, Coles. Modelling association football scores … *JRSS C* 46(2):265–280 | 1997 | [doi](https://doi.org/10.1111/1467-9876.00065) | Peer reviewed | Abstract | English football 1992–95 | Three seasons | Scores | Poisson regression with changing form |
| 17 | Rue, Salvesen. Prediction and retrospective analysis of soccer matches in a league. *JRSS D* 49(3):399–418 | 2000 | [doi](https://doi.org/10.1111/1467-9884.00243) | Peer reviewed | Record | Football | Not stated | Scores | Dynamic Bayesian attack and defense |
| 18 | Koopman, Lit. A dynamic bivariate Poisson model … *JRSS A* 178(1):167–186 | 2013 | [doi](https://doi.org/10.1111/rssa.12042) | Peer reviewed | Abstract | Premier League, tested on 2010–12 | Not stated | Scores | State space bivariate Poisson |
| 19 | Baio, Blangiardo. Bayesian hierarchical model for the prediction of football results. *J. Appl. Stat.* 37(2):253–264 | 2010 | [doi](https://doi.org/10.1080/02664760802684177) | Peer reviewed | Abstract | Serie A 1991–92 and 2007–08 | Two seasons | Scores | Hierarchical attack and defense, with a mixture |
| 20 | Shmueli, Minka, Kadane, Borle, Boatwright. A useful distribution for fitting discrete data. *JRSS C* 54(1):127–142 | 2004 | [doi](https://doi.org/10.1111/j.1467-9876.2005.00474.x) | Peer reviewed | Record | Not sport | Not stated | Counts | Conway–Maxwell–Poisson |
| 21 | Hvattum, Arntzen. Using ELO ratings for match result prediction in association football. *Int. J. Forecast.* 26(3):460–470 | 2010 | [doi](https://doi.org/10.1016/j.ijforecast.2009.10.002) | Peer reviewed | Record | Football | Not stated | Match result | Elo as a predictor |
| 22 | Cattelan, Varin, Firth. Dynamic Bradley–Terry modelling of sports tournaments. *JRSS C* 62(1):135–150 | 2012 | [doi](https://doi.org/10.1111/j.1467-9876.2012.01046.x) | Peer reviewed | Abstract | NBA 2009–10, Serie A 2008–09 | One season each | Win, draw or loss | Bradley–Terry with moving averages |
| 23 | Whelan, Klein. Bradley–Terry modeling with multiple game outcomes with applications to college hockey. *Math. Appl.* 10(2):157–177 | 2022 | [doi](https://doi.org/10.13164/ma.2021.13) | Peer reviewed | Abstract | US college hockey | Not stated | Regulation, overtime or shootout result | Extended Bradley–Terry |
| 24 | Glickman, Stern. A state-space model for National Football League scores. *JASA* 93(441):25–35 | 1998 | [doi](https://doi.org/10.1080/01621459.1998.10474084) | Peer reviewed | Abstract | NFL 1988–93 | Six seasons | Score margin | Bayesian state space |
| 25 | Glickman, Jones. Models and rating systems for head-to-head competition. *Annu. Rev. Stat. Appl.* 12(1):259–282 | 2025 | [doi](https://doi.org/10.1146/annurev-statistics-040722-061813) | Peer-reviewed review | Abstract | Many sports | Review | Win probability | Bradley–Terry, Thurstone, Elo, Glicko |
| 26 | Davis, Robberechts. Biases in expected goals models confound finishing ability | 2024 | [arXiv](https://arxiv.org/abs/2401.09940) | Preprint | Abstract | Football | Not stated | Goals above expected | xG calibrated for groups of players |
| 27 | Noel. Expected by whom? A skill-adjusted expected goals model for NHL shooters and goaltenders | 2025 | [arXiv](https://arxiv.org/abs/2511.07703) | Preprint | Part | NHL, five-on-five | Not recorded here | Goal on a shot | xG with shooter and goalie skill |
| 28 | fastRhockey. PWHL expected goals model | 2026 | [page](https://fastrhockey.sportsdataverse.org/articles/pwhl-expected-goals-xg-model.html) | Technical documentation | Full | PWHL, fitted on 2024–25, tested on 2026 | Not recorded here; 10,593 shots had no distance | Goal on a shot | Logistic regression, then Platt scaling by strength |
| 29 | Schuckers. DIGR: a defense independent rating of NHL goaltenders | 2011 | [page](https://www.sloansportsconference.com/research-papers/digr-a-defense-independent-rating-of-nhl-goaltenders-using-spatially-smoothed-save-percentage-maps) | Conference paper | Abstract | NHL | Not stated | Save percentage by place | Spatial smoothing |
| 30 | Thomas. Inter-arrival times of goals in ice hockey. *JQAS* 3(3) | 2007 | [doi](https://doi.org/10.2202/1559-0410.1064) | Peer reviewed | Abstract | NHL | Not stated | Time between goals | Semi-Markov process |
| 31 | Robberechts, Van Haaren, Davis. A Bayesian approach to in-game win probability in soccer. *KDD '21* | 2021 | [doi](https://doi.org/10.1145/3447548.3467194) | Peer-reviewed conference | Abstract | Football | Not stated | Win, tie, loss at each minute | Bayesian model of goals still to come |
| 32 | Maddox, Sides, Harvill. Bayesian estimation of in-game home team win probability for college basketball. *JQAS* 18(3):201–213 | 2022 | [doi](https://doi.org/10.1515/jqas-2021-0086) | Peer reviewed | Abstract | NCAA men 2012–20 | Eight seasons | Home win at each moment | Bayes with a pregame prior |
| 33 | Beaudoin, Swartz. Strategies for pulling the goalie in hockey. *Am. Stat.* 64(3):197–204 | 2010 | [doi](https://doi.org/10.1198/tast.2010.09147) | Peer reviewed | Abstract | NHL | "Extensive" | Simulated results | Simulator with Bayesian rates |
| 34 | Ali, Mohamed. Closing the gap: … NHL goalie pull timing. *LINHAC 2026* | 2026 | [doi](https://doi.org/10.3384/ecp221001) | Conference paper | Abstract | NHL 2015–25 | 7,047 decisions | Goals after a pull | Covariate adjustment |
| 35 | Gill. Late-game reversals in professional basketball, football, and hockey. *Am. Stat.* 54(2):94–99 | 2000 | [doi](https://doi.org/10.1080/00031305.2000.10474518) | Peer reviewed | Abstract | NHL and others | Not stated | Leader after two periods wins | Poisson scores |
| 36 | Brander, Egan, Yeung. Estimating the effects of age on NHL player performance. *JQAS* 10(2) | 2014 | [doi](https://doi.org/10.1515/jqas-2013-0085) | Peer reviewed | Abstract | NHL 1997–2012 | 15 seasons | Scoring, plus-minus, save percentage | Fixed-effects regression |
| 37 | Brown. In-season prediction of batting averages. *Ann. Appl. Stat.* 2(1):113–152 | 2008 | [doi](https://doi.org/10.1214/07-aoas138) | Peer reviewed | Abstract | MLB 2005 | One season | Rest-of-season average | Empirical Bayes and Bayes |
| 38 | Schulte, Khademi, Gholami, Zhao, Javan, Desaulniers. A Markov game model for valuing actions, locations, and team performance in ice hockey. *DMKD* 31(6):1735–1757 | 2017 | [doi](https://doi.org/10.1007/s10618-017-0496-z) | Peer reviewed | Record | NHL | Not stated | Value of actions | Markov game |
| 39 | Liu, Schulte. Deep reinforcement learning in ice hockey for context-aware player evaluation. *IJCAI* | 2018 | [doi](https://doi.org/10.24963/ijcai.2018/478) | Peer-reviewed conference | Abstract | NHL | 3 million events | Value of actions | Recurrent network |
| 40 | Ritchie, Harell, Shreeves. Pass evaluation in women's Olympic ice hockey | 2022 | [doi](https://doi.org/10.1145/3552437.3555702) | Peer-reviewed workshop | Abstract | Women's Olympic hockey | Not stated | Value of passes | Model on positions from video |
| 41 | Tian, Xu. Determinants of fast attack performance … elite women's ice hockey. *PLoS ONE* 19(7) | 2024 | [doi](https://doi.org/10.1371/journal.pone.0306469) | Peer reviewed | Abstract | Beijing 2022 women | 28 games, 2,011 fast attacks | Winning and losing teams | Comparison of 29 variables |
| 42 | Lambrix, Carlsson, Säfvenberg. Goal-based performance metrics for ice hockey accounting for goal importance. *J. Sports Anal.* 11 | 2025 | [doi](https://doi.org/10.1177/22150218241290987) | Peer reviewed | Abstract | Not stated | Not stated | Value of goals | Goals weighted by time, manpower and score |
| 43 | Noel, Fonseca, Soares. The use of momentum-inspired features in pre-game prediction models … *IJCSS* 23(1):1–21 | 2024 | [doi](https://doi.org/10.2478/ijcss-2024-0001) | Peer reviewed | Abstract | NHL | Not stated | Game winner | Machine learning on recent trends |
| 44 | Weissbock, Inkpen. Combining textual pre-game reports and statistical data … | 2014 | [doi](https://doi.org/10.1007/978-3-319-06483-3_22) | Peer-reviewed conference | Record | NHL | Not stated | Game winner | Text and statistics |
| 45 | Radke and others. Analyzing passing metrics in ice hockey using puck and player tracking data. *LINHAC 2023*:25–39 | 2023 | [doi](https://doi.org/10.3384/ecp201.3) | Conference paper | Abstract | NHL 2021–22 | 1,221 games | Passing metrics | Tracking data |

## Evidence table, part 2: what it means here

Numbers match part 1. "Data" says whether the PWHL feed has what the method needs.

| # | Predictors | Validation | Reported performance | Main limits | Use for PWHL Explorer | Data | R packages | Difficulty | Decision |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Shots in nine zones | In-sample only | Placed 53–70% of games in the right league | Zones come from men's hockey; no shot speed or passes | Direct evidence that shooting differs by league | Partly: the feed has no missed shots | nnet, marginaleffects | Low | **Applied**: fit on PWHL data only |
| 2 | Not stated | Not stated | 112.4 and 179.4 expected, 126 scored | One team; abstract only | Warns against borrowed models | Yes | None needed | Low | **Applied**: no borrowed xG |
| 3–6 | Players on the ice, teams, zone starts | Not stated | Not stated | Many shared shifts, so estimates are noisy even with NHL volume | Would give real two-way ratings | **No shifts** | glmnet | High | **Defer** until shifts are published |
| 7 | Shot type and place | Not stated | Weighted shots do well, "but not better than traditional statistics" | Early preprint | A reminder to compare with simple baselines | Yes | glmnet | Low | **Applied**: baselines in every table |
| 8 | Shooter, goalie, context | Resampling | Small shooter gaps, marginal goalie gaps | Shootouts only | Supports a coin flip for shootouts, given about 320 attempts here | Few attempts | brms | Medium | **Applied**: shootouts are even |
| 9 | Betting odds | Not stated | Not stated in the part read | Needs betting odds | Shows how random hockey results are | No odds used | brms | High | **Applied** as a caution |
| 10 | Opponent's record, expert information | No held-out test | One worked example | No evidence that it predicts well | Little beyond hierarchical Poisson | Yes | brms | Low | Covered by the Bayesian goal model |
| 11 | Teams, home ice, manpower | Not stated | "Seems to perform adequately" | One season | Basis for goals as a random process | Partly: manpower time is not listed | stats | Medium | **Applied** for in-game odds, without penalties |
| 12 | Goal and penalty rates | Bets against the market | Positive return | NHL market, one strategy | The approach fits, the result may not | Partly | stats | Medium | Investigate when penalty time is reliable |
| 13, 14 | Attack, defense, a shared term | Historical data (13); not stated (14) | Not stated in the part read | More parameters | Tested here: no shared term | Yes | stats | Medium | **Tested, not adopted** |
| 15 | Attack and defense | Not stated | Not stated | One season | Same conclusion as Poisson scores | Yes | stats | Medium | Not needed: Poisson fits |
| 16, 18 | Attack, defense, form | Betting returns on later games | Positive return | Draws are common in football | Basis for ratings that change | Yes | stats, glmnet | Medium | **Tested**: attack and defense model |
| 17, 24 | Strength that drifts | Forecasts of later games | Not stated in the part read | Heavy computation | Natural choice for changing teams | Yes | brms, rstan | High | **Tested**: state space model ties with Elo |
| 19 | Attack and defense | One later season | Notes that shrinkage can be too strong | Mixture needs more data | Same family as the site's Bayesian model | Yes | brms | Medium | In use as the Bayesian option |
| 20 | Any | Not applicable | Not applicable | Slow normalizing sum | Tests over- and under-dispersion | Yes | stats | Medium | **Tested, not adopted**: ν = 0.99 |
| 21 | Elo difference | Not stated | Not stated | Football | Basis for the default model | Yes | None | Low | In use as the default |
| 22 | Recent results | Not stated | Not stated | One season each | Close relative of Elo | Yes | glmnet | Medium | **Tested**: lowest log loss, not clearly better |
| 23 | Team strength | Not stated | Not stated | College hockey | Right outcome types for 3-2-1-0 points | Yes | glmnet | Medium | Investigate with more seasons |
| 25 | Past results | Review | Review | Review | Guides the choice of rating system | Yes | None | Low | **Applied** |
| 26 | Shot features, player groups | Not stated | Standard xG understates one elite player's finishing by 17% | Football | Warns about goals minus xG as skill | Yes | None needed | Low | **Applied**: luck ranges and carry-over |
| 27 | Skill added to shot features | Held-out shots | Gains of 1–5% | NHL volume; may be circular for judging skill | Keep a neutral model for judging players | Yes | brms | Medium | **Applied**: talent model kept separate |
| 28 | Distance, angle, type, strength | Later season | Log loss 0.2627 against 0.2808, AUC 0.703 | Missing distances were set to 0 feet | Same league and feed: the best outside comparison | Yes | stats | Low | Compared; our inputs avoid that fault |
| 29 | Shot place | Not stated | Not stated | NHL volume per goalie | A goalie here faces a few hundred shots, too few for her own map | Too few shots | mgcv | Medium | Defer maps; use one shared surface |
| 30 | Puck possession and place | Not stated | A goal shortens the rest of the game by about 20 seconds | NHL | Small effect | No possession | survival | High | Defer |
| 31 | Score, time, strength | Not stated in the part read | Says models built for other sports do poorly late in a low-scoring game | Football | Closest match for a low-scoring game | Yes | stats | Medium | **Implemented** in `R/in_game.R` |
| 32 | Lead, time, pregame odds | Later seasons | Competitive with other methods | High-scoring sport | Confirms starting from pregame odds | Yes | stats | Medium | **Applied** |
| 33, 34 | Score, time, manpower | Not stated | Finds strategies that NHL coaches do not seem to use (33) | NHL | Explains late scoring | Partly: pulls are listed, but not reliably | stats | High | **Applied** as higher late rates; advice deferred |
| 35 | Score after two periods | Not stated | The leader wins about 80% | Old seasons | Check on the in-game model | Yes | stats | Low | **Applied** as a sense check |
| 36 | Age with player effects | Several methods agree | Forwards peak at 27 to 28 | Men; correcting selection matters | The PWHL has three full seasons, too few for its own curve | Too few seasons | mgcv | High | Defer; do not borrow the NHL curve |
| 37 | Early-season record | Later in the same season | Shrinkage beats raw averages | Baseball | Basis for shrinking scoring rates | Yes | stats | Low | In use in projections |
| 38, 39 | Full play-by-play, possession | Not stated | Consistent within a season (39) | Needs millions of events | 63,696 events here, no possession | **No** | None suitable | Very high | **Defer** |
| 40, 41, 45 | Tracking or video | Not stated | Not applicable | Data not public | Shows what tracking would add | **No** | None suitable | Very high | **Defer** |
| 42 | Time, manpower, score | Not stated | Not stated | Measures value, not skill | Could weight goals by win probability | Yes, now | None | Low | Investigate: see [ROADMAP.md](ROADMAP.md) |
| 43, 44 | Recent form, text | Not stated in the part read | Not stated | NHL volume | Form is weak with 30 games a season | Partly | glmnet | Medium | Form tested in regression; no gain |

## Can NHL methods be used here?

| Difference | Effect | What this project does |
|---|---|---|
| **Scoring.** Fewer goals per shot, above all from the high slot (1) | NHL shot weights would be wrong | Fits every shot model on PWHL shots |
| **Size.** 6 teams, then 8, then 12; 360 finished games in all | Flexible models overfit, and comparisons are weak | Strong penalties, shrinkage and a rule for replacing a default |
| **Expansion.** Two new teams in 2025–26 and four in 2026–27 | No history for new teams | Starts them at the league average in Elo, and lets the Bayesian model learn them from a wide prior |
| **Short seasons.** 24 to 30 games | Ratings settle late | Carries part of last season over |
| **Points.** 3-2-1-0, unlike the NHL's 2-1-0 | NHL standings code is wrong | Uses its own points and tiebreakers |
| **Shot recording.** Shots on goal and blocks, but no missed shots | xG cannot be compared with totals from unblocked attempts | States the outcome everywhere: a goal on a shot on goal |
| **No shifts.** On-ice lists only for goals, and incomplete | No RAPM, WAR or defensive ratings | States this on the Methods page |
| **Shot type.** Missing more often for goals than for saves | A "missing" category would leak the result | Gives those shots the usual mix of types |

## What the evaluation methods literature changed

- **Scoring rules.** Log loss, Brier score and CRPS are proper: an honest forecast does best on average (Gneiting and Raftery 2007; Czado and others 2009). Accuracy is not, so it decides nothing here. Constantinou and Fenton (2012) argue for the ranked probability score when outcomes are ordered. That applies to regulation, overtime and loss, and was noted for later.
- **Calibration.** Van Calster and others (2019) call it the weak point of prediction models. Intercept, slope and groups of predictions are now reported for xG and for in-game odds.
- **Dependent data.** Roberts and others (2017) show that random folds can flatter a model when rows are related. Folds now keep each game whole. The effect here was small: 0.00003 in log loss.
- **Sample size.** Riley and others (2020, 2024) explain how to plan for it. Tests on a few hundred games cannot settle small differences, so each comparison has an interval.
- **Sports evaluation.** Davis and others (2024) separate testing a model's predictions from testing whether an indicator is useful. The carry-over test for goals above expected is of the second kind.

## Starting list from the brief

| Item | Result |
|---|---|
| Macdonald, Lennon and Sturdivant 2012 | Found: 7 |
| Bayesian approach to goals in hockey | Found and read in full: 10 |
| Competing process hazard models | Found: 6 |
| Predicting coin flips | Found: 8 |
| "Bayesian Spatial Modeling for Evaluating Hockey Goaltending Performance", MIT Sloan | **Not found** under that title. The closest Sloan paper located is DIGR (29), which is a different work |
| fastRhockey xG documentation | Found and read in full: 28 |

## Also found, not used as evidence

- Trinci 2026, *Markov Decision Processes and Expected Threat Models in Women's Hockey*, Concordia University thesis ([record](https://openalex.org/W7221485052)). Abstract only. It adapts expected threat to hockey and would need puck locations between events.
- Yang 2016, *Estimating the win probability in a hockey game*, Laurentian University thesis ([record](https://openalex.org/W2593564570)). Abstract only.
- Cisyk 2026, *Assessing the Impact of Shootouts on NHL Game Importance*, Sports Innovation Journal ([record](https://openalex.org/W7223718707)). Abstract only. It measures game importance by simulation, as the site's "stakes" do.

## Recommendations

| Recommendation | Basis | Status |
|---|---|---|
| Fit shot models on PWHL data only | 1, 2 | Done |
| Keep a player-neutral xG model for judging players | 26, 27 | Done |
| Show what luck alone would give | 8, 26 | Done |
| Use Poisson scores | 11, 13, 14, 20 and our tests | Done |
| Keep Elo until another model is clearly better | 21, 22, 25 and our tests | Done |
| Add in-game win probability from goals still to come | 31, 32 | Done |
| Regulation, overtime and shootout results in one Bradley–Terry model | 23 | Next, with more seasons |
| Attack and defense ratings that change over time | 17, 18, 24 | Tested; recheck each season |
| Value goals by win probability added | 42 | Investigate |
| Aging curves | 36 | Defer: needs about five seasons |
| RAPM, WAR and defensive ratings | 3–6 | Defer: needs shifts |
| Possession, passing and tracking models | 30, 38–40, 45 | Defer: needs tracking |
