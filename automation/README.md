# HIEC LinkedIn Learning automation

This is a local Playwright runner for the test account. It uses the normal HIEC course catalog and LinkedIn Learning video player. It does not call progress or EC Points write APIs. The existing `E:\test-mooc\ec-points-framework` is a separate localhost simulator and does not update `member.hiec.com.vn`.

## How it works

- At 07:00, `start` picks up to four LinkedIn Learning courses aiming at 8 hours of unviewed video time measured from each LinkedIn contents list (catalog durations are only the first estimate), opens them, and plays the videos at 2x, two lessons at a time by default (`HIEC_CONCURRENCY`, 1 to 4), dropping to one if a player stalls. A stalled player is reloaded and resumes; nothing is marked without LinkedIn's Viewed marker. A course with any video already marked Viewed is skipped and replaced, because its catalog duration includes watched time. Courses whose video is under half the catalog duration (mostly text) are skipped. Trailers and format notes are not counted, media stays paused until a lesson is played, and a course with no newly viewed video is never recorded as viewed. DevOps Foundations, Urban Futures and Measuring Sustainable Development are always excluded. The run records catalog minutes, measured unviewed video minutes and any shortfall. It logs stalls or login failures and never seeks to the end of a video.
- At 19:00, `review` reads the EC Points page and records the hours and points actually displayed. HIEC says LinkedIn data updates daily, so a completed video run may appear later. If `start` is still running, `review` asks it to read the page and waits up to 15 minutes.
- Chrome uses a dedicated Playwright profile in `work\hiec-automation\chrome-profile`. It cannot safely attach to the already running Keshi profile, so the same test accounts need a one-time sign-in in this profile.
- Run logs and state live under `work\hiec-automation`. Do not share the Chrome profile directory; it contains login sessions.

## Completion and recording

A course goes from `videos_viewed` (every content video marked Viewed) to `history_confirmed` only when LinkedIn's Learning History lists a card with its exact title and a Completed date. The run looks for up to about 10 minutes, then records `history_pending`; `review` and `npm run history` check again. Trailers are played so the course can complete but do not count towards the 480 minutes.

`start` records the EC Points hours before playing. At least 48 hours after a confirmation, `review` compares the hours gained with the confirmed minutes and logs `BUG: completed learning not recorded in EC Points` if they fall short. The EC Points cards are monthly, so a comparison across a month change is reported as not comparable.

## Resuming selected courses

Every selected course is kept in `state.json` under `courses`, with one evidence entry per lesson marked Viewed. A course that was interrupted or failed is reopened from its course page at the next `start`, before any new selection; only its remaining unviewed video counts towards that day's 480 minutes, and new courses make up the rest. A lesson is counted once. A course waiting for Learning History is rechecked, not replayed. A course that gained nothing in its last two runs is still retried, but the day's plan no longer relies on it. Courses selected before this record existed are imported using the URLs in the run log.

## State folder

Set `HIEC_STATE_DIR` to choose where the Chrome profile, logs and state are kept (a relative path is resolved from the project folder). Without it, an existing `..\..\work\hiec-automation` folder is used, otherwise `%LOCALAPPDATA%\hiec-automation`. The paths below named `work\hiec-automation` mean this folder. For scheduled tasks, set it as a user environment variable (`setx`) and sign out and in again.

## One-time sign-in

From this folder run `npm install`, then `npm run setup`. A Chrome window opens HIEC and LinkedIn Learning. Sign in to the test accounts, return to the terminal, and press Enter. The setup command checks both sign-ins and saves the browser profile.

If only the HIEC sign-in has expired, or LinkedIn will not load, run `npm run setup:hiec` (the same as `node automation.mjs setup --hiec-only`). It opens HIEC alone in the same profile, checks for the EC Points link and saves the sign-in without loading or checking LinkedIn. `review` can then run; `start` still needs LinkedIn.

## Run now

Run `npm run start` to begin a full daily run immediately. It may take several hours depending on course duration and site behavior. Run `npm run review` to read EC Points, or `npm run status` for the saved run state.

Run `npm run audit:completion` to inspect every selected course against LinkedIn's current table of contents and complete Learning History. The audit writes `completion-audit.json` in the state folder. A course is treated as complete only when all required video and article items are Viewed and LinkedIn lists it as Completed. Chapter quizzes may remain optional in LinkedIn's course completion rule; the audit reports them separately. The daily runner now opens unread articles and checks their Viewed markers before requesting Learning History confirmation.

If a run ended with a course error but a fresh audit now shows every item Viewed and the course Completed, run `npm run reconcile:audit`. It updates the course records from that audit without rewriting the historical run result or adding unverified learning minutes. The command refuses to run while the profile is locked or the audit is older than 30 minutes.

For a one-off extra run after the current run finishes, set `HIEC_TARGET_MINUTES` to a higher cumulative daily video target (480-1440) for that process, then run `npm run start`. A value of 720 asks for about 240 additional minutes after 480 minutes were already marked Viewed today. The scheduled 07:00 run keeps its 480-minute default. Do not run two instances against the same Chrome profile at once. `run-extra-when-idle.ps1` waits for the scheduled task and profile lock to clear, then starts a one-off run for the specified local date and cumulative target.

For exactly one additional course, run the waiting script with `-OneExtraCourse`. It starts a one-off run after the active task ends and selects at most one new HIEC course with at least 60 minutes of unviewed video. Courses already selected but unfinished are resumed separately.

For two additional courses on the same local date, run `powershell -ExecutionPolicy Bypass -File .\run-extra-when-idle.ps1 -RunDate YYYY-MM-DD -ExtraCourses 2`. The helper waits for the active scheduled run, then starts two sequential one-course runs. Before each run it opens the dedicated Chrome profile, clicks the FPT Software sign-in button if needed, and verifies the HIEC EC Points link. Each run chooses a fresh course from HIEC and resumes any selected course still unfinished. Check `extra-run.log` and `state.json` for actual completion; scheduling alone does not mark a course complete. `npm run reauth:hiec` runs the sign-in check on its own.

## Daily schedule

Run `powershell -ExecutionPolicy Bypass -File .\install-tasks.ps1` once. It creates two Windows tasks for 07:00 and 19:00 in the computer's local time zone. The tasks run when the user is signed in, and run after login if the scheduled time was missed. The computer must be powered on for a run to start. The Task Scheduler entries are named `HIEC LinkedIn Start 0700` and `HIEC EC Points Review 1900`.

If LinkedIn changes its player or HIEC changes its course catalog, inspect `work\hiec-automation\automation.log` and update the selectors. A course counts as viewed only when LinkedIn marks every video in its table of contents; quizzes are not attempted. Only the EC Points page can confirm recorded hours.

`npm run lesson -- <linkedin-lesson-url>` plays one unviewed lesson end to end and checks the Viewed marker; run it before a full run if playback has been failing. A run stopped midway is recorded as `interrupted`.

`npm run smoke -- <linkedin-course-url>` checks login, EC Points, course selection and the table of contents without starting a course or playing video.
