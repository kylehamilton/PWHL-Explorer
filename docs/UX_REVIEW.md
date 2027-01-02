# Website review

Every kind of page was opened in a real browser, in fan and analyst mode, in light and dark, at phone (390 × 844 and 320 × 640), tablet (768 × 1024) and desktop (1280 × 900) sizes. Screenshots of version 5 and version 6 use the same games.

## What version 5 did well, and was kept

The header, type, team colors, compact tables, game replay, goal videos, season switcher, team following, shareable ratings and the split between fans and Analyst mode. Version 6 adds to these and replaces none of them.

## Problems found and fixed

| # | Problem in version 5 | How to see it | Fix |
|---|---|---|---|
| U-01 | A game that had not been played led to a dead end: "No replay for this game" | Open any upcoming game | A full page: odds, how it could end, likely scores, what is at stake, and the two teams |
| U-02 | The home page did not say how recent its games were | Home page | "Includes games through Thursday, December 31", beside the update date |
| U-03 | No goalies, no change in the playoff race and no sign of which games matter | Home page | Leading goalies, biggest changes in playoff odds, and games that matter most |
| U-04 | Win bars used colors that did not match the team's badge. Ottawa was gray, and Vancouver was brown in one game and orange in the next | Home page, light mode | Bars start from the badge color. Every pair of teams uses its own colors, and a test checks all 66 pairs |
| U-05 | The track record mixed odds published before games with odds worked out later | Predictions | Two separate views, each labeled |
| U-06 | Ranges were labeled "Most likely" | Player projections | "Middle projection" and "80% range" |
| U-07 | Goals above expected had no sense of luck | Player and goalie pages | The range an average shooter or goalie would get from the same shots, in a sentence |
| U-08 | Similar players gave a percentage and no reason | Player page | "Alike in assists and goals. Least alike in hits" |
| U-09 | Nothing showed how a game's odds moved | Finished game | A win probability chart. Select a spot to jump the replay there |
| U-10 | No way to compare two teams | Teams | A comparison page, linked from team and game pages |
| U-11 | Playoff odds gave only in or out | Predictions | The chance of each place, home ice, and a What if tool |
| U-12 | Column names without a sort button sat lower than the others | Home page standings, "Last 5" | Aligned |
| U-13 | Times of 10 minutes and over broke onto two lines | Play-by-play | Wider column |
| U-14 | "The black mark" was white in dark mode | Goalie page | "The upright mark" |
| U-15 | Rink chart labels were first letters, so there were two M's, two S's and two V's | Methods | Team abbreviations |
| U-16 | Methods said talent estimates help predictions when the gain was about one standard error | Methods | It says so only when the gain is clear of chance |
| U-17 | On tablets the header took up three rows | Any page at 768 pixels | Two rows |

### Before and after

| Version 5 | Version 6 |
|---|---|
| ![Version 5: an upcoming game](screenshots/before-next-game.png) | ![Version 6: an upcoming game](screenshots/after-next-game.png) |
| ![Version 5: home page](screenshots/before-home.png) | ![Version 6: home page](screenshots/after-home.png) |

### New displays

| | |
|---|---|
| ![Win probability and expected goals, dark mode](screenshots/after-win-line.png) | ![Where each team could finish](screenshots/after-places.png) |
| ![What if](screenshots/after-what-if.png) | ![Power rankings](screenshots/after-power.png) |

## Accessibility

Checked against parts of WCAG 2.2 AA that a program can test. Both versions were put through the same checks.

| Check | Version 5 | Version 6 |
|---|---|---|
| Text contrast of 4.5 to 1, or 3 to 1 for large text | Passed | Passes |
| Targets of at least 24 × 24 pixels (2.5.8) | Failed on more than half of the 74 page views. Table links were 23 high, and some sort buttons 10 to 22 wide | Passes. Links inside sentences are exempt |
| Heading order | Skipped a level on Teams | In order, with one main heading on each page |
| Names for buttons, links, fields and pictures | Passed | Passes |
| Color is never the only clue | Mostly | Chart lines also differ in dash, and markers in shape. Values are printed |
| Every chart's numbers as text | Most charts | The new charts have a table, or print every value |
| Pages fit a 320-pixel screen, as at 400% zoom (1.4.10) | Not checked | Passes. Wide tables scroll inside their own frame |
| Page theme color | Missing | Set |

These checks now run in `tests/pages.test.mjs`, so a later change cannot undo them unnoticed.

**Not tested:** a real screen reader, voice control, and Safari. Automated checks find only some problems, so a session with a person who uses a screen reader would be worth more than another scan.

## Phones

No page scrolls sideways. Wide tables scroll inside their own frame, with a fade at the edge, and keep the name column in place. The finish table fits six places on a 390-pixel screen. The less important columns of the power rankings and projections are hidden on phones.

## Speed

Simulated phone: processor slowed four times, 10 megabits per second, files not compressed. Each figure is the middle of five loads, with the two versions measured in turn.

| Page | Version 5 | Version 6 | Data loaded, v5 | Data loaded, v6 |
|---|---:|---:|---:|---:|
| League | 2.01 s | **1.77 s** | 930 KB | 846 KB |
| A player | 1.89 s | **1.68 s** | 785 KB | 731 KB |
| Predictions | 2.04 s | **1.81 s** | 994 KB | 915 KB |
| A finished game | 1.98 s | **1.71 s** | 900 KB | 807 KB |

The first draft of version 6 was about half a second slower than version 5, because its files held every model's numbers. Now a small file with the default models loads for everyone. The full one loads only when someone picks another model in Analyst mode.

## Recommendations left open

1. **Test with readers.** Ask five fans and two analysts to find three facts each. No user has seen this version.
2. **Career pages** that cover every season in one place.
3. **Pictures of charts to download.** Tables can be downloaded as CSV and pages print cleanly, but charts cannot be saved as images.
4. **Comparing more than two teams.** Players can be compared in threes, and teams only in pairs.
