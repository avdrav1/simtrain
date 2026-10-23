# Carnegie: Decisions and Triage Rules

Last updated: 2026-10-23.

## Vision filter (DRAFT, Avniel to confirm)

Every add/decline decision gets checked against this. Edit it, do not work around it.

- Carnegie is a management sim in the A-Train tradition: lay track, run lines, grow towns and industry, and feel the economy respond.
- The campaign is the front door. It should teach the systems one at a time and then get out of the way.
- Sandbox stays fully open. Restrictions live in the campaign only.
- Historical eras are a feature, not decoration. If an era mechanic cannot be felt in play, it is not done.
- Primary audience: simulation players. Younger players are not a target for this version.
- Clarity beats text. Prefer icons and short labels; keep the voice warm and brief.

## Triage rubric

For each point of feedback:

1. Log it verbatim in `feedback-log/` with the tester and date. Never edit a log entry.
2. Separate the **problem** from the **proposed fix**. The problem goes on the backlog; the fix is a candidate.
3. Match against existing items. If it exists, bump the evidence count and add the tester's initials. Do not create a duplicate.
4. For new items, score severity, fit, and effort. Then one of:
   - **Add** to a tier.
   - **Park** with a trigger (usually "a second tester raises it" or "after item X ships").
   - **Decline** with a reason, recorded below.
5. Promotion rules:
   - Clear bugs and S-effort clarity fixes can enter Now on one tester.
   - Anything that changes the game's shape (economy tuning, mode changes, audience shifts) needs either two testers or Avniel's explicit call.
   - Subjective taste from one tester (sound, colors, preference toggles) goes to Later at most.
6. Borderline calls get flagged to Avniel, not decided by Claude.

## Decisions

### 2026-10-20, from Connor Thorpe's review

**Parked**

- **Seasons, weather, per-era tile textures.** Large art scope. The real complaint is that eras feel the same; C-01 and C-33 address the gameplay half. Trigger: a second tester calls out visual sameness, or C-01 ships and eras still feel flat.
- **Showcase as a passive background view instead of a game mode.** Depends on what Showcase is for. Trigger: Avniel decides Showcase's purpose, or a second tester reacts to it.
- **Drop other game modes until the campaign is strong.** A strategy call, not a backlog item. Flagged for Avniel. If accepted, it means no new mode work until C-01 lands, not removing modes.
- **"Produce 200 steel ingots within this budget" style challenges.** Good idea, but it belongs inside the C-01 outline rather than as its own item.

**Declined**

- **Limit the number of undos.** Conflicts with the thing the same tester praised most about the UI. Undo encourages experimentation, which the game wants. Reason to revisit: evidence that undo is used to trivialize a level.
- **Copy SimCity / Cities: Skylines presentation.** The principle (icons over text) is adopted as a standing rule above. The specific references are inspiration, not a work item.
- **Narrow the target audience to one age range.** This is a positioning decision Avniel owns. Recorded in the vision filter as "simulation players, younger players not targeted." No backlog item.

**Dropped (tester retracted)**

- Stop dropdown shows stations the train cannot reach (video 00:50:08). He found at 00:53:42 that the list was correct and his own mistake. Not logged as an item.

### 2026-10-20, campaign scope (C-01)

**Decided: re-theme the existing maps.** Same map count, towns, and dates. Each map gets one mechanic as its main objective, in roughly this order: passengers and stops, freight to a depot, the coal-ore-steel chain, businesses, signals and multiple trains on one line, capstone using all of them. Tools stay locked until their map. The end-of-campaign targets become mission-style objectives where they fit.

Options considered and not taken:
- Re-sequence only (no new objectives): does not fix the sameness he named.
- New progression-based campaign with unlocks and research: too large a bet on one tester.
- Short teaching campaign plus targets as the main game: leans on a mode one tester liked for ten minutes.

First step: build one map, the steelworks mission (C-01a), and put it in front of the next tester before outlining the rest. If the guided version produces the same "connecting the dots" satisfaction he described at 01:35, continue to C-01b. If not, revisit.

Side effect: starting money and time scale (C-15, C-16) get tuned on the prototype map rather than waiting for a second tester. The prototype's budget is its challenge, so the tuning is part of the design, not a global change.

**Needs Avniel's call**

- Mode list. In the video (01:22:48) he expected two entries, Campaign and Sandbox, and found the menu confusing. Same question as "drop other modes" above.
- Are the era mechanics (inventions, rail wear, January prices) core? Decides whether C-33 is Now-adjacent or flavor. Option 2 keeps the eras and dates, so this can wait until C-01b.
- Showcase: what is it for?

### 2026-10-21, from Ilia Poliatus's session

**What two testers on one build tell us.** Connor (designer, objective-driven) called the campaign a checklist and lost interest by minute 45. Ilia (sim player) failed map 3's deadline and then played for 50 more minutes growing a town, chasing yearly targets and running freight, and called the game fun. Different players, same conclusion: the fun is in the systems (freight, growth, targets), not in "connect N towns by a date." This supports the option 2 re-theme and the idea of using targets as objectives. It also says: never make a missed deadline a hard stop. "Keep playing without a goal" is where Ilia's best hour happened.

**Evidence rule applied.** Ilia's log is low confidence (poor transcript, no document), so evidence counts were bumped only where a timestamp or a frame shows the same problem. His video-only suggestions (cargo filter, interval timetables) went to Later with a "wait for a second ask" note.

**Resolved**

- C-29 looked like a conflict (Connor: no confirmation on next map; Ilia: don't push me to the next map). It is not. The win screen gets two equal choices, Keep building and Next map, with no second confirmation after either. Next map also becomes a standing action in the objective panel (C-06).

**Parked**

- Interval and night timetables (C-49) and per-stop cargo filters (C-48). Sim-depth features from one tester. Trigger: a second tester asks, or the campaign work is done.

**New open question**

- Time scale (C-16): Ilia ran at 8x and still spent a lot of time waiting; Connor said the date barely moved. Before touching the time scale, check what speed Connor played at. If he was at 1x the whole session, the fix may be making the speed control obvious, not changing the clock.

**Note for round 2 recruiting.** Ilia is the target audience and gave a stronger read on where the fun is than the written review did. Round 2 on the prototype should include at least one more player like him, not only designers.

### 2026-10-23, from Lorenzo "Exillius"'s QA report

**What a third tester adds.** Lorenzo is a paid QA engineer who followed the playtest kit: a written report with timestamps, two in-game reports with saves, and telemetry. He played the 10-19 build, like CT and IP, so everything shipped on 10-23 was new after his session. He rated it 7/10, played 1h30 against a 30-minute stop offer, and was bored "at no point." His fun matches the other two: lines turning a profit, the freight chain once it clicked, carrying on after the objective ended. His confusion also lands where theirs did: freight, the main line, train setup.

**Evidence rule applied.** Report lines count where the report gives a timestamp or a video, or where telemetry or a save backs them. QA-14 ("minor visual bug", no description) and QA-02's video were not received, so QA-14 is not counted anywhere and QA-02 counts on the written steps alone.

**Matched to existing items (evidence bumped):** C-05 (QA-06, QA-11), C-19 (QA-08), C-20 (QA-03 cargo half, QA-04), C-24 (QA-02), C-41 (QA-07). C-05 and C-20 had already shipped on 10-23.

**Added:** C-50 deadlock (Now), C-51 arrow keys change a timetable stop (Now), C-52 main line role (Now), C-53 station vs track tool (Next), C-54 growth visibility, C-55 longer profit periods, C-56 train models (Later).

**Moved up to Now:** C-24 and C-41 (two testers each, cheap; C-24 now includes a bug) and C-19 (three testers, the most-raised open item). Flagged for Avniel: C-19 is M effort, so moving it up is a scheduling call, not a rubric one.

**Already done, no item:** background music, which LE named as worth a point, shipped on 10-23 after his session.

**Not reproduced: QA-05, "no Steel Works for Coal."** All seven maps he played were generated again from their seeds, and every one has a steel works. The map before his new game (seed 511369, 1835) has a works, a colliery and an iron mine. Most likely he did not find it; on that build a works did not say where it was or what it needed, which C-02, C-04 and C-20 have since addressed. No item. Two things the check turned up for Avniel, not raised by any tester: map generation does not promise a whole chain (if no site fits, a works can be left without its mines), and campaign map 1 has a works and a colliery but no iron mine. Fine if map 1 is meant to be passengers only.

**Needs Avniel's call**

- **Let player track join the main line?** It was LE's answer to "what did you want to do that the game wouldn't let you?" Today the main line is the railway's, and it feeds your freight stations from its depot. Opening it changes the game's shape (who runs it, what the depot is for), so the rubric says two testers or Avniel's call. C-52 covers explaining it either way.
- **Freight tutorial.** LE asked for one. The steel mission (C-01a) is meant to be that. If round 2 finds it isn't enough, the freight map in the C-01 order is where it goes, not a separate tutorial.

**Counter-evidence logged:** C-15 (he won map 2 with $848 left of $1,050,000) and C-16 (never waiting; changed speed himself in three of seven maps).

### 2026-10-23, mode list (Avniel)

**Decided: New game offers two things, Campaign and Sandbox.** This settles the mode-list question from 2026-10-20 (CT expected exactly those two). Sandbox is the old "Game" mode under a new name, with the same rules (connect the towns by a deadline, then keep building) and the same options. The steel mission is the last step of the campaign, after the six maps, and opens once Archipelago is won. The campaign should teach one mechanic per map and build up to the full steel mission; that is still the C-01b and C-01c work. Runs, the daily run and showcases leave the menu but keep working from their links, so nothing is deleted and no saves are lost.

## Process notes

- Each new tester gets one file in `feedback-log/`. Video sessions get a transcript appended to the same file. When the transcript is poor, sample frames and record a timeline from them; count evidence only from lines with a timestamp or a frame behind them.
- The backlog is the only doc that changes often. Decisions is append-only by date. The vision filter can be edited at any time, with the change dated.
- Item IDs are stable. Never reuse an ID after an item is dropped.
