# Backlog status

Where each backlog item's work stands. `backlog.md` and `decisions.md` here are verbatim copies of the playtest files kept in `~/Projects/carnegie-feedback/`; replace them whole when those change, and keep progress in this file only.

States: **in progress** (branch being worked) · **on next** (merged into `next`, playable at next.carnegiegame.com) · **shipped YYYY-MM-DD** (on carnegiegame.com).

| ID | Branch | State | Notes |
|---|---|---|---|
| C-01a | `steel-mission` | in progress | Standalone Steel mission (`?mission=steel`, start menu); campaign maps unchanged until it tests well. Includes C-10 and C-12 for this mission. |
| C-01b | `campaign-spike` | survey only | `design/campaign.md` on that branch: code-grounded survey of today's campaign and tester quotes. Its 8-map proposal predates the 2026-10-20 scope decision (re-theme existing maps); not merged. |
| C-02 | `steel-buyers` | on next | Works and yard panels list metal buyers with reach badges; selecting highlights them on the map. |
| C-03 | `funds-warning` | on next | Low-funds toast (under 2 days of bills) and an In the red card, each naming the biggest cost. |
| C-04 | `status-icons` | on next | Map badges for towns, stations and industry with a one-line cause; rider tooltips. |
| C-05 | `trains-list` | on next | Toolbar Trains list; buying is an explicit Buy a train action. |
| C-06 | `restart-map` | on next | Try this map again, Restart this map, Next map in the checklist and Game menu. |
| C-07 | `bulldoze-fixes` | on next | Bulldozing is undoable, in order. |
| C-08 | `bulldoze-fixes` | on next | A station's platform track goes with it unless the line runs through. |
| C-09 | `route-objective` | on next | Bug: editing a timetable sent a running train back to its first stop, so the run in progress never counted. |
| C-10 | `steel-mission` | in progress | Per-mission tool list; sandbox and campaign maps unchanged. |
| C-12 | `steel-mission` | in progress | Goal sentence plus progress for the mission; C-14 wording settled there. |
