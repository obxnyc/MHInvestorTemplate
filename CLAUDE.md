# Working agreements

## Give the whole link, never a path

When there is something for the owner to go and do, write the full clickable
URL. Not `/setup`, not "the setup page" — the address, in full, on its own
line. A path is a thing you have to assemble, and assembling it wrong is how
an evening gets spent on a 404.

This cost a real hour: a dead hostname was lifted out of `.env.example` and
handed over as though it were the live site, and three rounds of instructions
were aimed at a domain that does not resolve.

### The live site

```
https://app.larabeehomesllc.com
```

**Use this address for everything the owner is sent.** "mh-investor-template"
is only the Vercel project's original name and the owner asked not to see
it -- that was one part of what Larabee Homes does. The domain was confirmed
serving the app on 10 November 2026: the scheduler's call to it came back
200 from the app's own route. https://mh-investor-template.vercel.app still
answers and is the fallback if the domain ever misbehaves.

| Page | Link |
| --- | --- |
| Home dashboard | https://app.larabeehomesllc.com/home |
| Messages (shared line) | https://app.larabeehomesllc.com/ |
| Team chat | https://app.larabeehomesllc.com/team |
| Jobs | https://app.larabeehomesllc.com/jobs |
| Properties | https://app.larabeehomesllc.com/properties |
| Crew clock | https://app.larabeehomesllc.com/clock |
| Timesheets | https://app.larabeehomesllc.com/timesheets |
| Friday pay | https://app.larabeehomesllc.com/pay |
| Crews & texts | https://app.larabeehomesllc.com/crew |
| Setup check | https://app.larabeehomesllc.com/setup |
| Which build is live | https://app.larabeehomesllc.com/api/whoami |

`inbox.larabeehomesllc.com` in `.env.example` and the README is a placeholder
and has never resolved. DNS for `larabeehomesllc.com` is at Squarespace.

**Dana Forsyth is a man** -- he, not she. Never infer from a name.

### Vercel

Team slug `larabee-inbox`, project `mh-investor-template`.

| Screen | Link |
| --- | --- |
| Environment variables | https://vercel.com/larabee-inbox/mh-investor-template/settings/environment-variables |
| Deployments | https://vercel.com/larabee-inbox/mh-investor-template/deployments |
| Domains | https://vercel.com/larabee-inbox/mh-investor-template/settings/domains |
| Runtime logs | https://vercel.com/larabee-inbox/mh-investor-template/logs |

Not https://vercel.com/dashboard, and not the team-wide Environment Variables
page in the left sidebar — that one lists every project's variables and has no
Add button, which cost a round trip.

`ANTHROPIC_API_KEY` exists three times, one per environment. Production is the
one that matters; replacing only Development changes nothing and reads as the
fix having failed.

### Supabase

Organisation **Larabee-inbox**, project **Larabee-inbox**, on the Free plan.
The branch is `main`, marked PRODUCTION.

**The project ref is `tubrcwtfuqvgdkklbtyl`.** Postgres 17.6, us-east-1, host
`db.tubrcwtfuqvgdkklbtyl.supabase.co`. It went missing for months because
every screenshot of it was of the app rather than the address bar -- and in
the end nobody had to read it off anything: the Supabase connector's
`list_projects` simply said it. The dashboard for it is
https://supabase.com/dashboard/project/tubrcwtfuqvgdkklbtyl and the SQL
editor is https://supabase.com/dashboard/project/tubrcwtfuqvgdkklbtyl/sql/new

The SQL editor is the second-to-top icon in the far-left rail. The Run button
is top right; the right answer to a migration is `Success. No rows returned`.

**Every migration raises "Potential issue detected".** The editor flags any
query containing `alter`, `drop` or `update`, and a migration contains all
three by definition. Say so in the same message as the link, before they hit
it -- a warning nobody warned them about reads as "I have been handed
something dangerous", and stopping to ask costs a round every time.

Then say what the destructive-looking lines actually are, in one sentence, so
the reassurance is checkable rather than just confident.

### A filename is not a thing to paste

"Paste in `docs/shared-line/037-....sql`" came back as that path typed into
the SQL editor and a `syntax error at or near "docs"`. Of course it did: the
only thing in the message that looked like something to copy was in a code
block, and a code block says copy me.

The owner has no checkout. A path means nothing on their machine, and asking
for file CONTENTS by naming the file is asking them to do a step that does not
exist for them.

So: link the file on GitHub and say which button copies it.

https://github.com/obxnyc/MHInvestorTemplate/blob/main/docs/shared-line/037-the-vacancy-clock-and-the-inquiry.sql

The copy icon is the two overlapping squares at the top right of the file,
beside the download arrow. One press puts the whole file on the clipboard,
which beats four hundred lines of SQL in a chat message and beats a path
every time.

The general rule, and it is the same one as the whole-link rule at the top:
**anything the owner has to go and do must be a thing they can click or copy,
not a thing they have to assemble.** A repo path is an instruction to a person
with the repo open. Nobody reading these messages has the repo open.

### The rule when an id is missing

Give the top-level link plus the clicks, say why it cannot be exact, and ask
the owner to paste the address bar when they land. Then write it down here.

### Nobody should be pasting SQL

The owner asked not to be in this loop at all, and he is right: a migration
is not a decision, it is a chore, and it had been costing a round trip every
time -- a link, a copy icon, a warning to ignore, and somebody reading
`Success. No rows returned` back to me.

`docs/shared-line/apply.mjs` applies them from here. `run.mjs` already does
that from a laptop and cannot do it from this container: outbound traffic
goes through an HTTP proxy, a proxy carries HTTPS and not the Postgres wire
protocol, so port 5432 is refused however the policy is set. `apply.mjs`
speaks Supabase's Management API over 443, which the proxy does carry, and
needs nothing installed -- `fetch` and no more, because a container with no
`node_modules` is the ordinary case here.

It keeps the same `schema_migrations` ledger as `run.mjs`, so the two cannot
disagree about what has been applied, and it makes the same refusal on the
dangerous first run.

**THE ANSWER WAS THE SUPABASE CONNECTOR, and it took four rounds to find.**
Connector traffic goes through Anthropic's servers rather than the session's
network, so there is no domain to allow, no token to generate and no header
to configure -- the owner presses Connect at
https://claude.ai/settings/connectors, signs in to Supabase the ordinary way,
and `mcp__Supabase__apply_migration` applies migrations from here. That is
the route. Use it.

Everything below about tokens and network secrets is the long way round, kept
because `apply.mjs` still works from a laptop and because the reasoning about
the proxy is worth having. **Read the connector registry before asking the
owner to configure networking.** Three rounds went on asking him to paste a
token into a settings dialog -- twice with instructions that were wrong about
which dialog -- when one search for "supabase" would have found a connector
that needed one click and no credential handling at all. He had every right
to be short about it.

**One thing has to exist before `apply.mjs` can do anything, and it is one
dialog.** The first draft of this asked for two -- a token in an environment
variable AND `api.supabase.com` added to the allowed domains -- and that was
reading half the page. A **network secret** does both at once, and does the
first one better.

A network secret is a key stored on the cloud environment that Anthropic's
proxy adds to outbound requests for the hosts it lists, AFTER the request has
left the container. So the token is never in the environment, never in a
file, and never in anything printed here -- and the hosts on a network secret
are reachable whatever the network access level says, which is why the
allowed-domains edit is not needed at all.

The clicks, because the owner has to be able to follow them without
assembling anything:

1. Generate the token at https://supabase.com/dashboard/account/tokens --
   **Generate new token**. It starts `sbp_`. Not the anon key, not the
   service role key, not the database password.
2. In the running session, the caret after the session title at the top,
   then **Edit cloud environment**.
3. The **Network secrets** row, then **Add secret**.
4. Leave **Secret type** on **Bearer**. **Allowed websites** is
   `api.supabase.com`. The **Custom headers** row already reads
   `Authorization` with the prefix `Bearer`; the token goes in **Value**.
5. **Add**. It saves there and then -- it does not wait for **Save changes**,
   which is the sort of thing that costs a round.

The right answer is the secret appearing in the list with `api.supabase.com`
beside it. If it is marked **Not sent**, the note underneath says why.

Network secrets are Pro, Max, Team and Enterprise. `apply.mjs` takes the
token from `SUPABASE_ACCESS_TOKEN` too if it is set, which is the laptop
case; with a network secret nothing is set and it sends no Authorization
header at all, so the one the proxy adds is the only one.

**Not one line of it has met the real service.** This machine's egress
refuses api.supabase.com without that secret, so the endpoints are the ones Supabase's own
tooling uses and the shape of the replies is a hypothesis. Every failure
prints the status and the body it actually got, so one run corrects it
rather than leaving somebody guessing. `apply.mjs --check` asks nothing of
the database and reports whether it got through; it is the first thing to
run once that secret exists.

And the thing the harness taught, which is the oldest shape in this file
wearing new clothes:

**A stand-in that serves and spawns in the same process deadlocks itself.**
`apply-check.mjs` served the Management API from the harness process and
started the runner with `execFileSync`, which blocks the event loop -- so
the runner's fetch could not be answered until the runner returned, and the
runner could not return until its fetch was answered. It hung with no output
whatsoever, which reads exactly like a harness that is broken rather than one
that is waiting. The stand-in runs in a process of its own now.

Each of its guards was then broken in turn to confirm it fails, and one of
them did not. **The check that the token is never printed passed with the
scrubbing deleted**, because nothing in the fixture ever put the token
anywhere it could leak: the only reply carrying a credential was the 401,
and that run used a deliberately wrong one. The stand-in now echoes the
request's own `Authorization` header back inside a failure, which is a thing
real gateways do and is the entire reason the scrubbing exists -- and there
is a second check beside it asserting that the echo happened, so the day the
stand-in stops echoing, the guard does not go quietly back to proving
nothing.

Same family as the assistance-animal rule and the rate rule: **a fault that
is a no-op proves nothing**, and the fix is never to weaken the code but to
build the case where only that rule can answer.

### Node's fetch does not use the proxy, and says nothing about it

The first real run of `apply.mjs` failed with `fetch failed`, and the proxy's
own log showed no attempt at all. **`fetch` ignores `HTTPS_PROXY`** unless
`NODE_USE_ENV_PROXY` is set, and it has to be set before the first request --
so the request never left the container, and the error named Supabase for
something Supabase was never asked. `curl` does respect the proxy, which is
why `curl` and `node` disagreed about whether the host was reachable; when
the two disagree, the one that went through the proxy is the one telling the
truth. The runner now hands itself that variable and starts again. `NO_PROXY`
still applies, so a stand-in on localhost is unaffected.

**A rejected top-level await is an `uncaughtException`, not an
`unhandledRejection`.** Registering only the latter left node printing its
own crash report over the top of a perfectly good error message -- the tool
reading as broken at the exact moment it was working correctly and saying so.
Both are registered.

And the failure now says what it means: `fetch failed` on its own reads as
"Supabase is down", when in a cloud session it nearly always means the egress
policy refused the host and nothing was ever sent.

### A sale in this app is the record

I deleted five of SHB Investments' sale rows because an executed DocuSign
pack named six homes and the table held eleven. The pack was their most
recent purchase; the other five are homes they own in Elizabeth City, and
the pack said nothing whatever about them. Absence of evidence read as
evidence of absence, and the rows went.

**A sale entered in this app is the current record and supersedes Rent
Manager, a document, or any import.** It is somebody's typing. Nothing
reconciles it away, nothing deletes it to match another source, and a
document that covers some of a list is not a statement about the rest of
the list.

The shape is the oldest one in this file wearing new clothes: **a screen --
or a chain of reasoning -- that answers a narrower question than the one
being asked, and answers it confidently.** "Which homes are in this pack"
is not "which homes does this investor own", the same way `described`
keyed on rows was not "has this park been described" and `has` keyed on a
line was not "is this the deed line".

And the practical rule underneath it: **deleting somebody's data is not a
step in a plan.** Read-only work needs no permission and should not ask
for any. A delete is a different kind of act, and the standing instruction
to stop asking before running things was about migrations and chores -- it
was never a licence to remove records. Where a row looks wrong, say which
row and why, and let the owner decide.

## Shipping

The site deploys from `main`. Pushing the feature branch alone changes nothing
the owner can see; the merge is what ships it. Standing permission to merge
`claude/twilio-shared-number-property-4i3yu1` into `main`.

**A merge is not a deployment.** Vercel builds when GitHub's webhook tells it
to, and that webhook does not always arrive -- during a GitHub outage it does
not arrive at all. Eleven commits sat on `main` through a whole session while
the live site served a build from fourteen hours earlier, and every screen
written in that session was a 404 nobody had looked at.

Nothing about that is visible from here: this machine cannot reach
mh-investor-template.vercel.app, so "I merged it" is the last thing Claude can
honestly say about whether something shipped.

So **before telling the owner to go and look at a new screen, ask them for**
https://app.larabeehomesllc.com/api/whoami **and compare the commit to
`git log origin/main -1`.** That page exists for exactly this and it was in
this file the whole time -- three rounds were spent on "it is probably still
building" and "it is probably your browser" when one link would have answered
it in the first.

When they do not match, the fix is **Create Deployment** in the left sidebar
of https://vercel.com/larabee-inbox/mh-investor-template/deployments. It
builds what is actually on the branch and owes nothing to the webhook.

**Put `main` in that box, not a commit SHA.** Every commit here exists on
both `main` and the feature branch it was merged from, and Vercel resolves a
SHA to whichever branch it likes -- it picked the feature branch, warned
"this commit exists on multiple branches", and offered only **Create Preview
Deployment**. A preview is not the live site. The branch name gives **Deploy
to Production**, which is the button that matters.

The Create Deployment dialog is also the only place the real build error is
printed. The deployments list showed a failed cron deployment as an
unexplained Preview row; the dialog said "Hobby accounts are limited to daily
cron jobs" in full. **When a deployment is not happening and the list does not
say why, open that dialog.**

The general shape, and it is the oldest one in this file: **silence and
success look identical.** A merge that shipped and a merge that went nowhere
are the same thing on this end. Ask the deployment which it was.

## Instructions

Short. One task at a time, not a numbered plan with branches in it.

Links go inline in the sentence, as ordinary clickable text. Not in a fenced
code block -- a block says "this is something to copy", and a link is something
to click. Code blocks are for what gets typed or pasted: SQL, a variable name,
a value.

Say which screen, which button, and what the right answer looks like. Leave out
the reasoning unless it changes what they do.

## Laying out a park, or anything else drawn from a map

This took sixteen rounds and it should have taken one. Almost none of that
was the owner's fault: the instructions that were missing are ones Claude
should have asked for before writing a line, and the question "what should
I have told you?" has a short answer and a longer one.

### The short answer: six facts, asked for up front

Before drawing a park, ask for these. They are five minutes to answer and
they are the whole job.

1. **The rows.** Street, which side, and the house numbers in order,
   starting from a named end. "Lady Viola, even side, 3124 at the Pamalee
   entrance counting down to 3100 at the loop, thirteen lots."
2. **Which pads are empty**, and that empty is not the same as missing.
3. **Whether every home is the same model.** If it is, every rectangle is
   the same rectangle and they are all parallel -- rungs on a ladder.
4. **The shape of the property line**, and what forms each edge. "Square,
   and the west perimeter is Pamalee Drive."
5. **The road layout.** Here: two streets joined at the east end by a
   square connector behind 3100 and 3101, not a curve.
6. **A county GIS screenshot with the lot numbers on it.** This one was
   given early and is worth more than the other five together.

### The longer answer: what went wrong, so it does not again

**Ask before inferring.** Six attempts were spent deriving the park from
Cumberland's GIS and then from OpenStreetMap, when the owner knew every
answer. A map says where buildings are. It does not say which of them is a
home, which lot it is, which way the numbers run, or where the deed line
goes. Derive geometry; ask for meaning.

**Draw it and look at it before shipping.** Three rounds shipped on green
tests and came back obviously broken, because the tests asked whether the
numbers were in order and never asked what it looked like. A row folded
back on itself passes "fifty one lots, each with its own id".
`lib/__fixtures__/park-picture.mjs` renders the park and fails on the
things a picture answers: anything outside the line, rows that fold, lots
overlapping, homes not parallel, rows not starting level, the road leaving
the property. Run it before every push.

**Build the test park with the real shape.** A toy fixture hides the bugs
that matter. The horseshoe, the street names continuing past the site, the
rows short at one end -- each of those was a real fault that only appeared
once the fixture had that shape.

**Never move the fixture to make the check pass.** Done twice here. A
fixture is the claim about the world; bending it only hides what the check
found.

**When the correction is faster than the inference, build the correction.**
"Move homes" -- drag a pad, angle locked -- took twenty minutes and ended
the argument. It should have been offered ten rounds earlier.

### The same rule for a screen, not just a map

The owner card shipped with its fields off the side of the page, a tick
box stretched to the width of the card, and a date field clipped to
`mm/dd/y`. A type checker cannot see any of that and neither can a test
that asks what the data is.

`apps/inbox/lib/__fixtures__/card-picture.mjs` renders the card against
the real stylesheet at four widths and fails on what a picture answers:
anything out of the card, a page that scrolls sideways, a field too
narrow to type into, a tick box stretched into a box. Run it before
every push that touches the card or `globals.css`.

Two things it caught that are worth remembering. A bare `1fr` column is
`minmax(auto,1fr)`, so it never shrinks below the default width of the
input inside it -- three of those will not fit in a 23rem card, and the
fix is `minmax(0,1fr)` or `repeat(auto-fit,…)`. And `width:100%` on
`input` includes the checkboxes.

**A state name is not a class name.** `check` was already the setup
page's result card -- bordered, padded, coloured left edge -- and a tick
beside a sentence borrowed it on six screens. The stylesheet had the
same note about `.empty` from the last time this happened.

### A thing you have to aim at is a thing that is hard to use

Moving the homes shipped working and unusable. A single-wide is about
twelve pixels across at the zoom that shows a whole park, so taking hold
of one meant hitting a target smaller than the mouse cursor's own point,
and missing grabbed the map and panned the park instead. Worse, a click
while moving homes did nothing at all -- it returned early, so there was
no way to say *which* home you meant, and nothing for a key or a button
to point at.

Neither is visible to a type checker, to a test that asks where the
homes are, or to a picture: the map looks fine. What catches it is the
rule, and the browser.

`apps/inbox/lib/__fixtures__/grab-check.mjs` puts eight real
single-wides on a real MapLibre map in a real browser at the zoom a park
is looked at, and puts the pointer where a hand puts it -- on the pad,
just off it, between two, and nowhere near. It found a bug that reading
the code could not:

**MapLibre decides whether its first argument is a place or an options
object with `instanceof Point || Array.isArray`.** A plain `{x, y}` is
neither, so it is read as options, the query silently becomes the whole
viewport, and the answer is the topmost home on screen. Which is a home,
and looks like one, and is not the one under the hand. Pass `[x, y]`.

`apps/inbox/lib/__fixtures__/move-check.mjs` guards the rest as rules:
the grab widens into a box, a click still chooses a home while the park
is being arranged, the arrow keys give way to a text box and to the
browser's own shortcuts, a held key does not write once per frame, and a
rename that matched no lot is not reported as done. Each fault was
reintroduced in turn to confirm the check catches it.

Run both before every push that touches the map.

### Some parks are not rows, and the answer is a home at a time

Northside is a loop with homes along it, a cluster in the middle at its
own angle, and three that never fit any pattern -- the office, the
laundry, the one turned sideways at the end. Every attempt to say that
with one bearing and one spacing produced a park wrong in a way no
slider could fix, and the last one stacked fifty-nine pads on top of
each other.

**Add a home** drops one where you tap, and the panel beside the map
gives it its own angle and its own rectangle. The data model needed
nothing new: a row placed by its two ends already owes nothing to the
grid, and a row of one sits on its first end. So a home put down by
hand IS a row, with one number in it, whose ends are a metre apart. The
`turn` and `size` that make it its own shape live on the row, which
means a whole row can be angled or resized in one go and a single home
can be split out of one -- "give this one its own shape" -- without a
second idea for either.

**Sizes are offered in feet.** The model is metric because the earth
is; a home is 16 by 60 to everybody who has ever stood next to one.

Two traps worth keeping:

A size field cleared on the way to a new number reads as zero, and a
pad of no width is a pad nobody can find again. Ignore anything under
4 ft rather than applying it.

And `.btn.danger` is already the filled destructive button -- red
ground, white text. Overriding only its colour for a quieter one gave
**red on red**: a solid block with the words invisible inside it. That
is the third time a state name has been borrowed here (`.check`,
`.empty`, now `.danger`), so `card-picture.mjs` now also fails on text
whose colour is within 1.6:1 of what is behind it. Not a contrast
audit: this stylesheet uses a deliberately quiet grey for small labels
and that is a choice. The floor is "these words are not there at all".

**Clearing the drawing is part of placing by hand.** Fifty-nine pads
stacked on each other are in the way of the ones being put down, and
taking them off one at a time is fifty-nine confirmations. The clear-all
lives inside Add a home, not in the header -- a destructive button in
the header is one somebody presses by accident; inside the mode that
needs it, it is the step before the next one.

It also found the thing clearing them would have broken. A park whose
homes are all taken off has a plan with a boundary and no rows, and the
load keyed "has this park been described" on rows alone -- so the next
reload would have called it undescribed, offered the describe form
again, declined to load the plan, and lost the line somebody had drawn
by hand along with the homes. **A boundary counts as knowing the park.**

`apps/inbox/lib/__fixtures__/drop-check.mjs` holds the arithmetic: it
lands where you tapped, it points where you said, it is the size you
typed, a home split out of a row does not move or turn, and doing any
of it to one home does not touch its neighbours.

### The sale papers say what the generator says

`mobilehomedocumentgenerator.html` at the repo root is the owner's own
tool: fill in twenty-four boxes, get a Purchase Agreement and a Park
Land Lease, print to PDF, send off for signing. Both documents are
strictly per-home, so eight homes to one investor is sixteen documents
and sixteen passes through those boxes.

`apps/inbox/lib/papers.ts` is that generator's wording, **lifted
verbatim**, as pure functions over a typed deal. Nothing rewrites a
sentence of it. What the app adds is where the numbers come from: the
owner, the lot, the sale and the park's terms, read from the database.

**A contract that reads almost right reads right**, which is why
`lib/__fixtures__/papers-check.mjs` compares every fixed sentence in
`papers.ts` against the generator's own, character for character. It
also checks that no clause was dropped on the way across.

Two things that harness taught:

The first version of its prose extractor read the TypeScript as prose
and reported that `export function amortization(...)` was missing from
a contract. True, and not the question. **Compare what is inside the
backticks**, with the `${...}` holes cut out first so no backtick hides
inside one.

And the expected monthly payment was a number I typed, thirty cents
wrong. **A figure written into a test is a figure somebody invented.**
It now checks the payment by paying the loan off -- 240 payments, and
the balance must land on zero -- with a second case proving a cent more
a month would not.

The owner's own page (`/owners/<id>`) is where this lives, reached by
clicking the owner's name on a lot card: every home they hold across
every park, what they are charged each month, and the papers.

**The header at the top of the printed page is the browser**, not the
document -- Chrome and Safari print the page's title and address into
the page margin unless the tick box is cleared. There is no CSS for it.
The one trick that works, `@page { margin: 0 }`, leaves the browser no
margin to draw in and takes the top and bottom margin off every
continuation page with it: measured at 14 pages against 10 on the same
two agreements, which is a page 2 whose text starts at the paper's edge.
Not a trade worth making on a contract.

So the margin stays, the print dialog's **Headers and footers** is the
answer (each browser remembers it), and both the app and the generator
set `document.title` to the document's own name -- because the header
shows the title beside the address, and a contract headed
`file:///Users/.../Downloads/mobilehomedocumentgenerator (4).html` is the
sort of thing that loses a deal.

### A line drawn by eye is not the deed line

Above the map, over a boundary the owner had drawn by hand with the
mouse because the county's service had not answered: "The property line
is the county's, from parcel P139-50A."

The sentence only ever asked whether there WAS a line. The two look
identical on screen and are not the same claim -- and the difference
decides whether the next park takes a minute or another afternoon, so
it is exactly the thing somebody plans around.

`plan.fenceFrom` is now `"county"`, `"hand"`, or absent, and the
sentence says which. Absent is its own answer -- "does not say whether
it came from the county or was drawn by hand" -- because a park whose
line predates the question is not evidence either way, and guessing
there is the same lie in a new place.

The general shape, and it has now cost four rounds in three places: **a
screen that reports a state by testing whether anything is there at
all.** `described` keyed on rows. `has` keyed on a line. Both answer a
narrower question than the one being asked, and both answer it
confidently.

### The camera belongs to whoever is using it

Putting fifty-nine homes down by hand means zooming in on a corner of
the park and tapping. Between every pair of taps the map re-framed --
a four-hundred-millisecond zoom out, back to the whole parcel, so the
next tap had to begin by zooming in again. "It would fidget and
unzoom."

Two causes, and both are the map deciding it knew better.

**The number of homes was in the framing key.** Every home put down
changed it. What the framing is actually for is the park *arriving* on
screen, and that happens once -- so the key now asks whether there are
homes, not how many.

**The panel opening re-fitted the map.** The box narrows when the panel
appears and MapLibre has to be told, but telling it its new size with
`m.resize()` is the whole of what is needed. Re-fitting as well zoomed
the park out on the first tap of every session and again every time the
panel shut.

Underneath both: **while somebody is working on the map, the camera is
theirs.** Placing, moving, drawing the line, fitting the block -- in all
of those they have chosen a zoom and a corner, and the map taking it
back is the screen arguing with the hand. `Fit view` is there for when
they want it back. A view that arrives while the tools are out is still
recorded as framed, so putting them down does not then yank it.

The decision lives in `apps/inbox/lib/reframe.ts` rather than inline in
the effect, because the bug was one word in a cache key and nothing
about that is visible in a type, in a test of where the homes are, or
in a picture of the park. `apps/inbox/lib/__fixtures__/still-check.mjs`
runs the afternoon through it: fifty-nine homes, and the map may not
move.

**Either fix alone stops the fidget**, which made the first two guards
pass on the fault. A check that cannot tell two fixes apart cannot tell
you which one broke -- so the one that tests the key asks it with
nobody working, and the one that tests the guard asks it with somebody.

### Ask for the thing, do not wait to be told about it

Tenants had been submitting maintenance requests in Rent Manager's
Tenant Web Access for weeks and none of them reached the inbox.

The email path was built and is correct -- `parseRentManager` reads the
TWA notification, and `routeEmail` recognises it three ways (the
`rentmanager.com` sender, the "submitted from TWA" subject, and
"submitted via TWA" in the body). I suspected that path twice before
reading it, and both times it was already right.

The path is just long: Rent Manager sends a notification, a Gmail
filter forwards it, Postmark receives it, a webhook reaches here. A
request can fall down silently at any of the four, and nothing says so
until a tenant rings up.

**The issue itself never falls down. It is in Rent Manager, which is
where the tenant put it.** `/ServiceManagerIssues` is an endpoint the
probe has always been able to reach, and nothing ever fetched it --
it appeared twice in the codebase and both were diagnostics. So
`apps/inbox/lib/rm-issues.ts` asks for them. It backfills everything
already submitted, and re-running is safe because `ingest` refuses an
`external_id` it has seen.

The setup page at https://mh-investor-template.vercel.app/setup already
diagnoses the email half precisely -- including which Postmark status
means which failure -- so the answer to "is the forward working" was
always one page away. Read it before theorising.

**Field names from this account are a hypothesis, and the code says so
out loud.** Rent Manager Express, docs unreachable, no credentials on
this machine. So every field is read through `pick`, which tries the
spellings rmAPI is known to use, and the result reports BOTH the record's
real field names and which spelling answered for each thing. The preview
button is what settles it. A guess that reports what it saw can be
corrected in one round; a guess that fails silently cannot be corrected
at all.

One guard worth keeping: an empty field must not be reported as the one
that answered. `text()` already nulls the value, so the only thing that
goes wrong without the empty-string check in `pick` is the MAP -- and
the map is the entire diagnosis when a field comes back missing.

### What the deep probe said about Service Manager

The owner ran it against `larabee.api.rentmanager.com`. This is the
answer, not a guess, and it corrected three things I had wrong.

**The base record** is `ServiceManagerIssueID, Title, Description,
Resolution, IsClosed, CloseDate, CloseUserID, AssignedOpenDate,
AssignedCloseDate, AssignedToUserID, IsCustomerInitiated,
CustomerDescription, NoteText, CreateDate, CreateUserID, UpdateDate,
UpdateUserID, CreateWebUserID, IsAllowedToEnter, Age`.

**The embeds that answer are `Category`, `Status` and `Priority`.** My
first six -- Property, Unit, Tenant, ServiceManagerStatus,
ServiceManagerCategory, ServiceManagerPriority -- returned 404 every
one. Asked as a single list, one bad name fails the whole request, so
that version would have fallen back to bare records and silently
dropped the status and the category.

**`CustomerDescription` is what the tenant typed; `Description` is what
the office typed.** On a request somebody submitted themselves the
first is the one that says what is wrong, so it is read first.

**And the thing that is still open: a Service Manager issue, as this
endpoint hands it over, does not say which lot it is for.** No
PropertyID, no UnitID, no TenantID, and those embeds are refused.
`CreateWebUserID` is the Tenant Web Access user who submitted it and is
the most promising thread to pull; the deep probe's candidate list is
now the hunt for it. Until that is answered an issue arrives honestly
saying its location is unknown, because a request filed against the
wrong lot is worse than one filed against none.

`IsClosed`, `CloseDate` and `Resolution` are on the record, so closing
one here can be written back. The VERB rmAPI wants is not documented
anywhere reachable, so `closeIssue` tries PATCH, PUT and POST-as-a-list,
reports exactly what each attempt did, and remembers the one that
worked. It writes those three fields and the id, and nothing else --
checked as an exact key set, because a check that only asserts the three
are present lets a fourth be added to somebody's live
property-management system without anything objecting.

**Three of this round's guards passed on the fault**, all for the same
reason: the fixture could not tell the orderings apart. A record whose
`Description` is empty reads the same whichever way round the list is.
**A fixture that cannot distinguish the two answers is not testing the
thing it names.**

### The plan is part of the design

This deployment is on Vercel's **Hobby** plan, and two things I shipped
assumed otherwise.

**A function is killed at sixty seconds.** `maxDuration = 300` is not a
grant, it is a request the plan refuses. And a killed function does not
return JSON -- it returns whatever Vercel serves -- so the browser said
"Unexpected end of JSON input", which names the parser and tells you
nothing. The pull now stops with time to spare and reports `more: true`;
pressing again carries on, because everything already filed is skipped.
The browser reads the reply as text and parses it itself, so a 504 says
it was cut off rather than blaming the parser.

**A cron is triggered once a day**, whatever the expression says, within
a flexible hour. A more frequent expression is not clamped quietly: it
**FAILS THE BUILD**, with "Hobby accounts are limited to daily cron jobs".

That sentence used to read "can fail the deployment", and the very next
thing committed after it was `15 * * * *` -- hourly. Every deployment for
a day was refused. Twelve commits of work sat on `main` while the live
site served the build from before them, three rounds went on "it is
probably still building" and "it is probably your browser", and the owner
found it by opening the Create Deployment dialog, which prints the real
error where the deployments list does not.

So the schedule asks for once a day, and `lib/__fixtures__/plan-check.mjs`
holds it there: on Hobby every cron's minute AND hour must be fixed
numbers, because a star, a step, a list or a range in either one is more
than one firing. On Pro, change the expression and tell that file the
plan -- it names the plan in one line for exactly that reason.

**A rule a person has to remember is a rule that gets forgotten.** This
one was written down in this file, in bold, and shipped against anyway on
the same day. Writing it down is not the fix; the fix is the suite.

A third, smaller: **a cron expression beginning with a star and a slash
ends a block comment.** Written in words in the source for that reason.

The general shape: **the hosting plan is a constraint on the design, not
a detail of the deployment.** A timeout, a cron frequency and a function
size decide what a feature can be, and finding that out from a user's
screenshot is finding it out late.

### Run the migration against a real Postgres, do not read it

The photo in the team chat was not migration 027 and was not the
attachment check, both of which I offered before looking. It was this,
from 013:

    body text not null check (length(trim(body)) > 0)

027 added `media_paths`, the screen started saying "a screenshot with
no words is a whole message", and nobody came back to the constraint.
The rule was never "the body must say something" -- it was "the MESSAGE
must say something", and a photograph says plenty. 036 replaces it.

**The one line that matters has a trap in it that reading cannot
find.** `array_length('{}', 1)` is null, not zero; a CHECK that
evaluates to null PASSES; so a constraint written without the coalesce
lets every empty message through while looking exactly right.

So `apps/inbox/lib/__fixtures__/photo-check.mjs` starts a Postgres,
builds the table as 013 made it, and runs the migration: the photo-only
insert must fail BEFORE and go in after, words must still work, empty
must still be refused, and the whole thing must apply and replay on a
database where 027 was never run. It skips where there is no postgres,
the way the picture harnesses skip without a browser.

Three things that cost a round each:

**A fault that is a no-op proves nothing.** `if true and exists (...)`
is `if exists (...)`, so the guard passed and I nearly believed it had
teeth.

**A migration that will not apply is the most important failure a
harness can report**, and it was the one case that threw instead --
taking the whole run down as "the harness fell over" rather than naming
it. It is a named check now.

**Dropping `if exists` breaks the replay, not the first apply.** The
guard was right and my pairing was wrong. When a fault fails a
different check than expected, read which one before changing anything.

### A send that failed must not look like a send that worked

Dragging a photo into a team chat and pressing enter emptied the
composer, dropped the thumbnail, and showed no message. "It goes away
and nothing happens."

The route was careful and said exactly what was wrong -- which
attachment is not this thread's, that ten is the limit, that the
attachment could not be kept because migration 027 has not been run.
**The send fired the request and never read the answer.** It cleared the
words and the picture whatever came back, so a refusal and a success
looked identical from the chair.

Underneath it, a worse one. The route's fallback for the missing column
drops the attachment and inserts the words -- and a picture with no
words is a row with an empty body: a message nobody can see, reported
as sent. It now refuses instead, naming the migration.

Nothing is cleared until the server says it took it, and what it says
goes on screen. **The same shape as the park layout in a debounce and
the Saving…/Saved line: silence and success look identical, and the one
time they are not the same is the time it matters.**

`apps/inbox/lib/__fixtures__/send-check.mjs` has two halves and they are
not equal. The first states the contract runnably against a stand-in
server -- but it is a MODEL of the composer, not the composer, and
changing `DmPane` does not change it. Finding that out cost two guards
that passed on the fault. **The teeth are the source rules**, and one of
them checks ordering by position rather than by pattern, because a regex
for "clears before the fetch" matched none of the ways that line can be
written.

### An afternoon of work must not live in a debounce

Fifty-nine homes put down one tap at a time is an afternoon, and the
layout they make sat in an eight-hundred-millisecond debounce with two
missing ways out. Both are silent.

**Re-reading the park overwrote it.** `load()` replaces the layout on
screen with the server's copy, and a layout still waiting in the
debounce is the newer of the two -- so the very next thing anybody does
after placing the homes, pressing *Add lots*, would have put the
afternoon back the way it was. No error. Nothing on screen. `load()`
now awaits a flush first, and `flush` is in its dependencies, because a
stale flush closed over an old plan writes the old plan.

**Closing the tab never sent it.** The cleanup cleared the timer and
dropped what it was holding. Now `pagehide` sends it with
`keepalive: true` -- a fetch started as the tab closes is not sent
otherwise -- and the effect's own cleanup sends it too, because
navigating inside the app unmounts the screen without ever firing
`pagehide`.

**The plan waiting to be written lives in a ref**, not only inside the
timer's closure, because two separate paths have to be able to reach it.

And the screen now says *Saving…* / *Saved*, with a Try again on a
failed write. Silence and success look identical, and the one time they
are not the same is the time it matters.

`apps/inbox/lib/__fixtures__/keep-check.mjs` runs the real debounce
against a stand-in server: fifty-nine remembers, then a re-read, and all
fifty-nine have to come back. It also runs the same sequence *without*
the flush and requires that one to lose them -- a race check that cannot
fail is not checking a race.

### A park the map has never heard of is still a park

Northside drew fifty-nine numbered pads and nothing could be done with
any of them: no Move homes button, a drag that saved nothing, a nudge
that found no home to nudge. The homes were on screen the whole time,
which is what made it baffling.

`real` was what the TILES carried -- buildings, named streets, a
boundary -- and Pasquotank's basemap carries none of that there, so it
stayed null. The map falls back to the plan for *drawing*, so the park
appeared; but every feature that works ON a home was keyed on `real`,
and so none of them existed.

The two are now separate. `harvested` is what the map handed over, and
only the sentences that are *claims about the map* read it -- "All N
lots, laid along…", "Fit to aerial", the reading hint. `real` is the
park however it came to be known: the harvest when there is one, the
plan's own drawing otherwise. Everything that moves, saves or opens a
home works on that.

The general shape of this: **a fallback that covers the drawing but not
the doing.** The screen looks complete and is inert, and nothing fails
loudly enough to find.

### A fit that overlaps the pads is not a fit

The same park then fitted inside its boundary by squeezing fifty-nine
pads into room for thirty, and drew as one grey smear. Every number
present, in order, inside the line -- and nothing on it could be taken
hold of, because you cannot grab what you cannot tell apart.

`fitInside` now never shrinks below the room a home actually takes
along the row. Not its width: a home turned off square reaches further
along the row than it is wide, so it is
`width·cos(turn) + length·sin(turn)`. A row that then will not fit
overflows, and the screen counts the lots outside and says the number.
An overflow somebody can see beats a fit that lies.

### A park drawn past its own deed line still looks like a park

1140 Northside Rd shipped with fifty-nine numbered pads strung out in
two rows running a couple of hundred metres past the property line and
across a neighbouring field. Tidy rows, numbers in order, homes all
parallel -- `park-picture.mjs` is happy, and so is anyone who does not
happen to notice the blue line it crosses.

Two things were missing, and both are the same mistake: a correction
that exists but is not reachable, and a state that is wrong but is not
said.

**Fitting inside the boundary happened only on the way back from the
county lookup** -- a path a park takes once. A park whose line arrived
any other way had no way to ask for it. It is a button now, in the
header, whenever there is a line and rows to put inside it.

**Nothing counted the lots that were out.** The screen now says
"N of 59 lots are drawn outside the property line" above the map, so
the state is read rather than noticed.

`apps/inbox/lib/__fixtures__/inside-check.mjs` builds a park the size
of the real one inside a 12.5-acre parcel, at a spacing deliberately
far too wide, and asks the question the owner was asking: does pressing
the button put them all back inside? It also holds the rules the
arithmetic cannot see -- the button exists, the count is said, and a row
placed by hand is not quietly re-fitted (fitting changes the spacing,
and a placed row has none, so it would report success and move
nothing).

Three of its guards passed on a fault the first time, and each for a
reason worth remembering. A test parcel sharing the plan's own centre
makes the re-centring step untestable, because it has nothing to do --
offset it. And a source rule that greps for a phrase matches the
sentence explaining the phrase as readily as the button carrying it --
anchor on the call, not the words.

### One park must never be drawn as another

Three rounds were lost to a park in Pasquotank being drawn as the park
in Fayetteville, each time by a different route, and each time it read
as the new park being laid out badly rather than the old one still
being on screen.

**The screen started as Cross Creek.** The map reads the ground the
moment it loads, which is before the database has said which park this
is -- so the wrong park was harvested, and nothing afterwards threw it
away. A screen now starts as nothing: the spacings, and no rows.

**And then "nothing" was still Cross Creek.** The empty plan was
`{ ...RETREAT, rows: [] }` -- the rows taken off and *everything else
kept*, including the centre. So every park nobody had placed opened on
Fayetteville, along with Cross Creek's bearing, the end its numbers
count from, and the road its deed line runs out to. The guard above
allowed that line **by name**, so this check waved through the fourth
instance of the thing it exists to catch.

The empty plan now starts at `[0, 0]` and carries only what is general:
how far apart homes and streets usually are, and how big a single-wide
is. A park with no plan is placed by the pin on the property, which the
plan endpoint now returns. And **a park nobody has placed gets no map
at all** -- a sentence saying so, and the box to give it an address. An
empty screen that says why is not a worse answer than a map of the
wrong county; it is the only honest one.

Two lessons, both general. **A whitelist in a guard is a hole in the
guard** -- `one-park-check` now strips comments and forbids the screen
from naming the default park on any running line, full stop. And
**stripping the obvious part of a wrong default leaves the rest of
it**: taking the rows off a park does not stop it being that park.

**A flag that is null before it is false.** `described === false`
looked like "not described", but the answer is null until it is known,
and in that window the default drew. Ask `!== true`.

**An allowance spent before anyone was listening.** Harvest attempts
are capped so a hopeless map stops being asked; the counter ticked even
with no handler attached, so the cap was reached before the plan
arrived and the tiles were never read again.

**One park's street name in shared code.** The property line ran out to
`/pamalee/i` on every park in the system. Harmless, because no other
park has that road, and wrong, because the park that does is not
special. Facts about a park belong on its plan.

A picture does not catch any of these -- the picture looks like a park.
`apps/inbox/lib/__fixtures__/one-park-check.mjs` guards the rule
instead: outside the line defining an empty plan, the screen may not
name the park written into the code, and it may not draw or harvest
before that park's own plan has arrived. Each fault above was
reintroduced in turn to confirm the check catches it. Do that too when
adding to it -- a guard nobody has seen fail is a guard nobody has
tested.

### What is not reachable from here

arcgis.com, services.nconemap.gov, the Census geocoder, Nominatim and
Overpass are all refused by egress policy, through curl and through the
fetch tool alike. So are supabase.com, api.supabase.com and vercel.com --
which is why a migration cannot be applied from here at all until the
network secret above exists, and why "I merged it" says nothing about whether the
site built. Web search is not. So county data cannot be tested
against the real service from this machine, and guessing coordinates
from a screenshot produced a park four kilometres from where it stands
-- do not do that again. Test the logic against a stand-in server, say
plainly what could not be verified, and let the deployment, which is
not blocked, do the real call.


### A phone does not know where it is, and the answer has an error bar

The crew clock has to say whether somebody is on the property. A browser's
position comes with an accuracy in metres -- the radius it is about 68% sure
the handset is inside -- and indoors that is routinely 50 to 200, and on a
cold start a kilometre. A seventy-five-metre fence tested with
`distance <= radius` against a fix accurate to two hundred metres is not
answering the question. It is reading noise, confidently, with somebody's
wages on the other end.

So `lib/fence.ts` has three answers and not two: inside when the WHOLE error
circle is inside the fence, outside when the whole of it is outside, and
**cannot tell** otherwise -- which is the common case, not the edge. A fix
with no accuracy at all is not a fix with accuracy of zero: a device that did
not say how sure it is has not said it is certain.

The same shape as the property line that only ever said whether a line
existed, and `described` keyed on rows, and `has` keyed on a line. **A screen
that reports a state by testing whether one number is under another answers a
narrower question than the one being asked, and answers it confidently.**

Two rules around it that are not geometry. **The fix is recorded, never
enforced** -- a clock-in off site goes in as off site, because a man who
cannot clock in has no record of his hours at all, which is worse for him and
much worse in front of a wage claim. And **the tracking belongs to the shift,
not to the login** -- a ping may only be written against an open shift, in the
row policy and not only in the route, and the screen says so in a sentence.

### A guard standing behind a second guard is a guard nobody has tested

Four of this round's guards passed when the rule they name was deleted,
because something else answered first.

The assistance-animal rule looked proven until it was removed and nothing
changed -- the pet patterns happen not to match "service dog" either. Ask it
where both rules fire: "I have a dog, she is a service dog".

The bathroom bound could be widened from 4 to 31 without a check noticing,
because the bedroom bound rejects 11/15 on the eleven. Ask it with 4/15.

The rate rule was never reached, because "an hour" and "a week" are already
not-a-budget words. What it catches on its own is "$40,000 a year".

And the vagueness threshold was redundant on a 75m fence, where the error-bar
rule refuses a kilometre-wide fix anyway. What it is for is a big fence: a fix
accurate to a kilometre, standing on the pin of a 1.5km boundary, is
geometrically inside and tells you nothing.

In each case the fault was a no-op, and **a fault that is a no-op proves
nothing**. The fix is never to weaken the code -- it is to find the case where
only that rule can answer.

### A harness that dies on a fault reads as a harness that is broken

Four faults took a run down with a TypeError and a line number, because an
assertion reached into a field the fault had just removed. That reads as "the
harness fell over", not as "the fault defeated this one check", and it is the
same lesson as the migration that would not apply in 036.

Every assertion is a thunk now, and `t` reports a thrown one as a named
failure. Wrapping them mechanically needs a scanner that understands comments:
an apostrophe in a `// person's` comment ran the first version off the end of
the file.

### An anchor that runs on past its own block

`/action === "sign-off"[\s\S]{0,600}?\.eq\("staff_id", me\.id\)/` matched the
`.eq` in the block AFTER the one it was about. So deleting the filter from
sign-off still matched, and a sign-off reaching every person's shifts passed.

**Cut the block out first, then match inside it.** Same family as anchoring on
the call rather than the words, which cost a round in `inside-check.mjs`.

And a guard that bans one setter's name is a guard the next person walks past
with a different name. Ask the real question: nothing may be written to state
before the answer has been read.

### A fixture that gives one of everything cannot tell two answers apart

The best-fit rule in `lib/leaks.ts` -- each person's single best lot, never
every pairing -- passed with the rule deleted, because the fixture gave each
person exactly one clean match. With one match, best-of and sum-of-all are the
same number. Two matching lots, and they differ.

Third time this exact shape has come up (the Service Manager orderings, the
adrift lots, this). **If you cannot say which number the wrong answer would
give, the fixture is not asking the question.**

### Things that typecheck and are wrong

**A positional destructure with a query inserted in the middle.** The
dashboard's `Promise.all` hands every query after the insertion point the
wrong rows, and it compiles, because the shapes happened to be compatible.
New queries go at the end.

**A Supabase select built by concatenation.** The client infers the row type
from the select text, so a joined string turns every field on the result into
an error rather than a column. One string literal.

**A radius table listing kinds the codebase does not have.** `quad` and
`apartment` were invented and `mh`, `multi` and `lot` were missing, so three
real kinds would have fallen to a default wrong for all three. The harness
reads the kinds out of `property.ts` and checks the two lists against each
other rather than trusting either.

**A guard that stopped being awaited.** `authorized` was a plain boolean in
four cron routes and became a promise when the rule moved into
`lib/cron-key.ts`. `if (!authorized(req))` still compiles -- a promise is an
object, an object is truthy, `!` of it is `false` -- so every one of those
routes went from refusing strangers to admitting everybody. Green types,
unchanged reading, open door. `cron-key-check.mjs` asks it of EVERY call
site rather than of the four that exist today, because the next route
written is the one that gets it wrong.

**`timingSafeEqual` throws on a length mismatch.** The `a.length ===
b.length` in front of it is not an optimisation. Without it a key of the
wrong length is a 500 where a 401 belongs, and a 500 on an authorization
path reads as the app being broken rather than as the caller being refused.

### What running 038 found that reading it could not

A **GRANT to a role that does not exist is an error, not a no-op** -- the
migration did not apply at all until the harness created `anon` and
`authenticated`.

A **policy naming a schema that is not there fails at CREATE POLICY**, not at
query time, so a missing `auth` schema is a migration that will not apply
rather than policies that misbehave later.

The whole file **does** survive being pasted into the SQL editor as one
transaction, which `alter type ... add value` is the sort of statement that
historically would not. Worth knowing rather than assuming.

And **`revoke delete` changes nothing on a clean database**, because a new
table grants nothing to `authenticated` anyway -- so that guard was a no-op.
What the revoke is for is a project carrying a blanket
`grant all on all tables in schema public`, so the harness hands over that
grant first and then checks the migration takes it back.

One thing that nearly went out silently: the enum statement was wrapped in a
`do $$ ... exception when others then null $$`. `if not exists` already makes
it safe to re-run, and the handler would have meant the role quietly not
existing with nothing on screen to say so. **Ask whether the thing is there
afterwards rather than taking the absence of an error as an answer.**

### A fixture that trips its own guard is testing the guard, not the thing

Half an hour went on a failing check that read, every way I looked at it,
like `approve_shift_edit` was not committing. The function was correct the
whole time: the fixture opened a second correction against a shift that
already had one open, which is exactly what the unique index in 039 refuses,
and the resulting error came back wearing the clothes of the failure before
it.

Two things made it take half an hour rather than two minutes.

**I ran the harness twice and compared the two runs to each other.** Each run
builds a fresh database, so the state printed by one and the check results
printed by the other were never about the same rows. They contradicted each
other because they were different worlds.

**And the diagnostics printed in a different order than the results.** `t()`
collects into an array and prints at the end, so a `console.log` in the middle
appears ABOVE every ok and FAIL -- including the ones that ran before it. The
output reads as a timeline and is not one.

The thing that actually settled it was running the migration and the scenario
by hand in psql and reading what came back. Four commands, and the answer was
unambiguous. **When a harness and your reading of the code disagree, ask the
database directly before instrumenting the harness a third time.**

One real guard came out of it. `t("...", () => { try { ... } catch { return
true; } })` passes on ANY exception, including the wrong one -- so it now
matches the message: `/that request is not open/`.

### A guard that names a thing breaks when the thing is renamed

The clock screen's source rules listed three allowed setters by name. The
screen was rewritten with four, and two guards failed -- on a rename, not on
a fault, which is the same noise as a guard that passes on a fault and
exactly as useless.

The rule those guards are for is about one thing: the state holding the
server's record must not be written before the answer has been read. So the
setter's name is now read out of its own declaration
(`useState<State | null>`) and the checks are built from that. A proper
rename moves the guard with the code; deleting the write still fails. Both
were confirmed by doing each.

The pair to the lesson already in here -- a guard that BANS one name is a
guard the next person walks past with a different name. Either way: **derive
the name from the code, do not write it into the check.**

### Two different questions about a property

The crew clock's "Which job are you on?" dropdown came up empty on the first
phone that opened it. The list was built from the geofences, and a fence
needs a pin on the map, and most properties have never had one dropped.

Those are not the same question. The fence answers "can the phone tell me
where this man is" -- which most properties cannot answer. "Which job are you
on" is about every property on file, and **the whole reason for asking is
that the phone could not tell.**

Same shape as the park whose features were keyed on what the TILES carried.
A list keyed on the narrower question looks complete and is empty.

### The half of the application nobody had ever looked at

A photograph of a phone in a dark room found an invisible Clock In button,
and the picture harness had been green the whole time. It only ever drew the
daytime theme. The stylesheet redefines every colour token under
`prefers-color-scheme: dark`, so `background:#FFFFFF;color:var(--ink)` passes
every check and comes out white on white at night.

It draws both now, and on its first honest run it found a second invisible
control nobody had reported: `.chip` was defined TWICE, 1350 lines apart, so
the first block's correct `--dark`/`--dark-ink` pairing was dead code.

Then the measurement. `color:#fff` on `background:var(--accent)` is 7.1:1 by
day and **2.5:1 at night**, because `--accent` goes `#405981` → `#8AA4CE`.
Twenty-two rules did that and they are the primary buttons. Each coloured
ground now has an ink partner that inverts with it.

**2.5:1 is not "the words are not there", so the contrast floor cannot hold
this.** The guard is a source rule, and the first version of it was wrong in
an instructive way: it checked the SHAPE -- a literal against a token -- and
passed when the partner was given the same value in both themes, which is the
broken state wearing the right clothes. The rule that cannot be fooled is
**if the ground moves between themes, the ink must move with it.** A literal
is simply an ink that does not move.

The purest instance came later. `button{font:inherit;cursor:pointer}` never
set a colour at all, so every button that did not state its own was painted in
the browser's default black -- the name of every property, black on a
near-black card. In daylight the default is almost exactly `--ink`, which is
why it survived. **A colour that is never stated comes from somewhere that
knows about one theme.**

Writing the rule down is not the fix; this file already said it in bold after
the third time, and the fourth, fifth and sixth happened anyway.

### Three ways a harness reports success without checking anything

All found in the one file, `phone-check.mjs`, which loads the REAL pages.

**A server that was up and erroring read as no server.** The probe used
`r.ok`, false for a 500, so a build with no database env -- every page 500ing
-- was indistinguishable from nothing running, and it exited 0. Only a refused
connection is a skip. Up-and-broken is a failure that names the likely cause.

**A page that did not load was not a failure.** Next's error page has nothing
off the screen and nothing too small to tap, so the harness happily measured
it. A signed-in page that landed on the sign-in wall was measured as if it
were the page.

**And it could only reach the five public pages**, so the crew clock -- the
screen it was built for -- was the one thing it could not see. Every finding
about it came from a photograph. `stub-supabase.mjs` is a stand-in database so
the signed-in screens render locally, with TWO identities, because `crew` is
CLOCK_ONLY and is redirected away from every office screen: a crew-only
fixture checks nothing on /home, /jobs or /timesheets and reports a pass.

The stand-in itself then answered the wrong question three times: it could not
write, it did not model PostgREST's embeds (so `row.thread.title` was
undefined, every lookup MISSED rather than threw, and a fresh thread was made
per message -- reported as the route's behaviour), and it ignored `is.null`,
so "the shift that has not ended" matched every shift. **A stand-in that
ignores the question answers the wrong one confidently.**

It resets between runs, because two end-to-end posts left a thread behind and
another check failed on "three rows are listed" for a reason that had nothing
to do with what it was about.

### A menu that is shut is not a menu

The owner photographed a panel hanging off the left edge of the phone. It is
the account menu, at -90..94 on every phone width.

One selector. The header's wrap rule said `.apphead .av{margin-left:auto}`,
but the flex child is `.acctwrap` -- the avatar is INSIDE it, and an auto
margin on something that is not a flex child pushes nothing. So the avatar
stayed hard against the brand and a menu anchored to its right edge opened off
the screen.

No check could see it, because **everything here measures a page at rest and
this only exists once something is open.** The harness presses each control in
the header now, measures, and puts it back.

Two rounds inside that: the first run reported four findings on every page,
all of them the tab strip, which scrolls sideways on purpose -- the at-rest
check had a rule for that and the new one did not, and the real finding was
buried under false ones. And a full-width fixed backdrop is meant to cover the
screen, so it is not "off" it.

### Sixteen signatures, one at a time

"It only allows you to sign at the bottom and one blanket signature. It
should be at the first point needed to be signed, you click sign, then it
takes you to choose your type of signature or draw, and then it goes to
each individual signature."

Almost all of it already existed. `SignaturePad` has done typed-or-drawn
with a choice of hands since the seller's side was built, and `papers.ts`
has always marked every slot individually -- `signslot` and `dateslot`,
each with a `data-for`. What was missing was only the order of events: one
pad at the bottom, and `countersign` filling all sixteen from it.

So `SignHere` takes the signature once and then walks to each place. The
slots are wired as buttons on the DOM inside the frozen pack rather than
rebuilt as JSX, because **this page may not rewrite the document** -- what
is on screen is a preview of where the mark lands, and the signed copy
comes back from the server.

**Finishing requires every place placed.** The server still fills them all
from the one signature, as it must, so a screen that let somebody stop at
two of three would be describing a document that cannot exist.

**And the date is the signer's.** It was `new Date()` on the server, so a
deal agreed on the 12th and signed on the 1st was dated by a clock in
Virginia. It is a field now, defaulting to today rather than being today,
refused if it is not a real date and refused if it is in the future --
a signature dated tomorrow says the thing was signed before it was signed.

`sign-walk-check.mjs` drives the real page in a real browser against the
stand-in: it adopts a signature the way a thumb would, puts it in each
place, and asks whether it can be finished early. Three faults were put
back in turn -- fill-everything-on-adopt, finish-without-all, drop the date
-- and each is caught.

**A SERVER LEFT RUNNING SERVES THE BUILD IT STARTED WITH.** Those three
faults first came back "not caught", all three with the identical three
failures including "the investor's page is what loaded" -- which the date
fault cannot possibly affect. An old `next start` still held port 3100, the
rebuild had overwritten the chunks it was handing out, so the page 500'd on
its own javascript and the new server never bound at all. **Identical
failures from different faults is the shape of an environment that is
broken, not of guards that are weak** -- and the thing that settled it was
opening one page with the console attached rather than reading the summary
a fourth time.

Also: `pkill -f "next start"` matches the command line of the shell running
it, so the driver kills itself. Kill by pid.

And the stand-in now carries `signing_requests` with THREE slots, not one.
With one slot, "walks you to each place" and "fills them all at once" are
the same run.

### A harness that skips is a harness that passed

The stylesheet was fixed for the phone and the rule in this file says run
`card-picture.mjs` before any push that touches `globals.css`. It said
`skipped: no playwright here` -- in a container where playwright is
installed and working.

**Node resolves a bare ESM specifier against `node_modules` up the tree and
never against the global prefix or `NODE_PATH`.** Playwright is installed
globally in a cloud session, so `await import("playwright")` throws,
`chromium` stays undefined, and the harness says it is not there. `require`
does search those places -- `createRequire(import.meta.url)` finds it -- and
that is the same trick `run.mjs` already uses to reach `pg`.

Four harnesses had the identical loop: `card-picture`, `grab-check`,
`phone-check`, `print-check`. **Every one of them has been skipping in every
cloud session since they were written**, which means every stylesheet and
map change pushed from here went out with the harness that guards it never
having looked. All four take the fallback now.

And the shape, which is the one this file keeps a list of: **a skip prints
`exit 0` and reads like a pass.** It is the same family as the server that
was up and erroring reading as no server. A harness that cannot run should
be as loud as one that failed, or nobody will notice the difference -- the
only reason this was caught is that the skip was read instead of the exit
code.

### A check that cries wolf is worse than no check

The contrast check took the first background with any colour in it and treated
it as opaque. Rows sitting on `rgba(255,255,255,0.18)` over a dark red card
read as white-on-white: six findings on the crew clock, every one wrong, on
the one screen that mattered. It composites the layers now, which is what the
browser paints.

**Worse than no harness, because the real finding is in that list too.**

Fixing it introduced a second fault immediately: starting the walk at the
parent skipped a button's own background and turned six false findings into
eight different ones on other screens. Start at the element; its own
background is just the topmost layer.

### Two sorted lists stacked is not a sorted list

A text that arrived "just now" sat UNDER a colleague's message from twenty
hours ago. Staff threads and conversations were two correctly-sorted lists
rendered one after the other, so every staff thread outranked every text
however old. Both sorts were right. Stacking them threw the order away.

Nothing said a message was new, either. `conversation_reads` has existed since
migration 003 and the list had never asked it -- so a text, the one kind of
message that is always from outside, carried no mark while a staff thread did.

And it is **not** `last_message_at > last_read_at`. The newest message on a
thread is very often one we sent, and a queue that lights up for our own
replies is a queue nobody believes by the end of the week. The question is
whether the newest message FROM OUTSIDE is newer than the last time I looked.

The Unread tab, meanwhile, matched no branch in the query at all: it fell
through to no status filter and showed everything, closed threads included. **A
tab that looked like a filter and was a no-op.**

Two things the guard for this taught, both the oldest lesson in this file:

The fixture's three rows are INTERLEAVED in time on purpose -- the text newer
than the staff thread, which is newer than the old conversation. With the
staff thread oldest or newest, a merged list and a stacked one look identical.

And the read receipt was first set to equal the last message, which makes the
naive rule and the right one agree. It sits at the INBOUND message with our
reply after it, so the two answers differ.

### Reaching the office from the clock

The crew had no way to say anything. It goes to the office's staff thread,
**not the shared line** -- the mainline is the number tenants text, and a crew
message arriving there lands in the same queue as a tenant's.

One thread per person, found by its TITLE rather than by its membership,
because membership changes: somebody joins the office and a thread matched on
"exactly these people" silently stops matching and a second one is made.

**The line above the message is the server's.** The office's first reply to "I
need a part" is "where are you?", and the screen it was sent from already
knows. Read from the database, never from the request: a claim about which job
somebody is on is worth nothing if the person sending it chose the words.

### Five fixes downstream of a pipe that never carried water

The owner photographed the Rent Manager email: Tiffany Jernigan, her
number, and "1140 Northside #46, 1140 Northside Rd, Lot #45" in the
subject. "this cannot happen. it has to recognize that."

It could not. Her request in the app is `rm:issue:310`, from the hourly
API read, whose subject is the issue Title -- "Multiple" -- and which
carries no address of any kind, because Rent Manager's endpoint has
none to give. The email that has all of it has never reached this
application. **Zero inbound messages have ever carried a Message-ID.
Not one, since the day the forward was built.** 309 by the pull, 16 by
text, nought by email.

So a week went on the half that READS the address -- `matchPlace`, the
repair pass, `unitKey`, the lot lookup -- each one a real fault, each
one fixed, and not one of them reachable, because the half that
RECEIVES it has been dead the whole time.

**ASK HOW THE WORK IS GETTING IN BEFORE FIXING WHAT IS DONE WITH IT.**
One query -- count inbound messages by the mark each path leaves --
would have said this on the first day. It was run on the last.

And the reason nobody knew: the two paths are told apart by the id
stamped on the message (`rm:issue:<n>` from the pull, a Message-ID from
mail) and NOT by `conversations.source`, which both write as `zego`
because it is the maintenance-intake key. The setup page counted
`source` and reported "Email intake. Arriving. 200 zego" on a database
where no email had ever landed. A green line is worse than a missing
one.

So `lib/intake-health.ts` puts it in the 10am report, in the SUBJECT
when it is broken, because a fault in the body of a daily email is a
fault nobody reads about.

**The rule it has to get right is the one that is easy to get wrong.**
"No emails arrived" is not a fault -- a quiet week looks exactly like
that, and a check that shouts at one is a check nobody reads by
Thursday, which is worse than no check because the real finding is in
that list too. The fault is ONE PATH SILENT WHILE ANOTHER IS BUSY.
`intake-health-check.mjs` holds a broken week and a quiet week that
differ in one number, because with only the broken one in the fixture
"shout when no email came" and "shout when the forward is dead" are the
same rule.

Two faults in that harness were no-ops on the first run, both the same
shape as every other one in this file: a guard that tests for the
PRESENCE OF A NAME tests nothing about whether anything reads it.
`/intakePart/.test(source)` passed with the subject line no longer
using it, because the declaration was still sitting there. Ask the
subject template what it interpolates.

### What the pull cannot ever tell you

Settled, so nobody spends another week on it. A Service Manager issue
as `/ServiceManagerIssues` hands it over carries `CreateWebUserID` and
no PropertyID, UnitID or TenantID; Property, Unit and Tenant embeds all
404; and `/TenantWebUsers` and `/WebUsers` 404 by every spelling tried.
`/Tenants` has no web-user id to join back on either.

**There is no route from a pulled issue to a lot.** The email's subject
line is the only thing that says where a request came from, which is
why the forward is not a nice-to-have.

### Texts at a time of day: the scheduler is in the database

Crew reminders and Jose's 8:45 report need a time of day, and Vercel's Hobby
crons cannot say one -- once a day, somewhere inside the hour. So migration
051 turns on pg_cron and pg_net and the DATABASE wakes
`/api/cron/clock-texts` every five minutes; the route works out what is due in
Eastern time (Intl does daylight saving) and sends it. `plan-check.mjs` is
untouched because nothing was added to `vercel.json`.

The scheduler's token is generated inside Postgres (`private.cron_tokens`)
and checked there (`clock_cron_ok`, service role only). Nobody copies a secret
between two dashboards, which is the step that costs a round every time.

A text is CLAIMED before it is sent: the ledger row (`kind:person:day`) goes
in first and a second overlapping wake loses the insert. Send-then-record
sends twice whenever two wakes overlap.

**`staff.forward_to` is the ring group.** A number written there rings for
every tenant call. The clock texts read it as a fallback and never write it;
their own number is `crew_setup.phone`. Wages live in `crew_setup` too,
because every signed-in person -- crew included -- can read `staff`.

### A failed read must not say "nobody"

The office's live crew card said "Nobody is on the clock" while the header
above it said one person was. The stand-in had no `start_lat`, the select
failed, and an empty list rendered exactly like the truth. The route now
returns the error and the card says it could not read. Same shape as
`described` keyed on rows: the absence of an answer is not an answer.

### Zelle and Cash App cannot be paid from software

Neither has an API a business can send money through. `/pay` does the rest --
the amounts, a Cash App or Venmo link with the amount filled in, and one press
that records the run so nobody is paid twice. A true one-button payout needs
a payroll or payouts provider; that is the owner's decision, not a feature.

### Two foreign keys to one table and the embed fails outright

`shifts` points at `staff` twice (`staff_id`, `settled_by`) and so does
`shift_edits` (`staff_id`, `decided_by`). PostgREST refuses `staff(full_name)`
on either -- the WHOLE select fails, `data` is null, and the code reading it
carries on. The week grid read as nobody having worked, and the corrections
queue told an office that had run 039 to "run migration 039", so no crew
correction ever reached anybody. The stand-in does not model foreign keys,
so the phone harness could not see it either. Name the key:
`staff!shifts_staff_id_fkey(full_name)`. `embed-check.mjs` reads the
migrations for tables with two links to one target and fails any unnamed
embed on them.

### The week is Friday to Thursday

Pay goes out Friday for Friday to Thursday, so `WEEK_STARTS_ON` is 5 and the
crew's "this week", the office grid and the pay run are one week. Changing
only the pay screen would have shown a man 32 hours on his phone and paid
him for a different 32.

### The clock closes a shift nobody closed, and says so

At `auto_out` (6pm by default) on the day a shift began, or later if a ping
or a break says he was still working; never while the phone is still
pinging. `shifts.auto_clocked_out` marks it, Friday pay and the recap flag
it, and the man is texted with the link to fix it -- unless the shift ended
more than a day ago, which is a flag, not a text.

An open break from lunch is LEFT open when the clock closes the shift.
Closing it at six would deduct six hours of lunch nobody measured, and a
break with no end is never deducted. Only a break begun after six, the one
that moved the end, is closed with it -- a minute on, because a break must
end after it starts, and that minute is break so the hours stop exactly
where the break began.

A data change made once (Saturday some weeks, overtime off) does not go in
a migration file: a re-run would undo whatever was chosen on the screen
since.
### The morning report runs from the database, not from Vercel

The delinquency-and-vacancies email goes at 10am Eastern every day. Vercel's
Hobby cron cannot do that: it fires "within the hour" and a UTC expression
cannot follow daylight saving. So pg_cron in Supabase calls
`/api/cron/delinquency` at 14:00 AND 15:00 UTC, and the route sends only on
the one that is 10 o'clock in New York. `report_runs` is claimed before
sending, so a double fire cannot email the list twice, and it records
whether each send worked -- read it with the Supabase connector rather than
asking somebody whether the email came.

The schedule's key is generated by migration 051 and lives in Vault; the
route asks the database whether a key is right (`report_key_ok`). Nobody
copies it anywhere.

**Who gets it is a table, not code**: `report_recipients`, each row with a
`starts_on`. Adding somebody is an insert through the connector, not a
deployment, and a start date in the future is honoured.

A report Rent Manager could not produce is still sent, saying so. Silence
at 10am would read as "nobody owes" or "it broke" with no way to tell which.

**The vacancy half is the office's list, not Rent Manager's.** Rent Manager
calls a lot vacant when there is no lease on it, so a park bought last month
is fifty "vacancies" with no home on any of them. The first version read that
list; the owner caught it before it ever sent. `units.listing` (052) is
`for_rent`, `upcoming` or null, set on the Properties page, and no import
writes it. `is_vacant` still means what Rent Manager says, and the two are
different questions -- the same shape as the fence and "which job are you
on".

### Which build is live can be asked from here after all

This machine cannot reach mh-investor-template.vercel.app, but the database
can: pg_net is on (051). So instead of asking the owner to open
https://mh-investor-template.vercel.app/api/whoami, ask Postgres through the
Supabase connector --

    select net.http_get('https://mh-investor-template.vercel.app/api/whoami');

-- then read the answer a second later from `net._http_response` by the id
it returned, and compare `commit` to `git log origin/main -1`. The same
trick does a dry run of a cron route with its real key and real data.

### And so can the whole setup check

Whether the Anthropic key in a build is accepted, whether Twilio points at
this deployment, whether email is arriving -- all of it could only be read
by a person signing in, opening https://app.larabeehomesllc.com/setup and
reading a line back. "Did the redeploy take" was somebody else's afternoon
every single time, and the owner was right to be short about it: **do not
make him do anything that can be done from here.**

`/api/setup` takes the reports key as well as an admin session, so --

    select net.http_get(
      'https://app.larabeehomesllc.com/api/setup',
      headers := jsonb_build_object(
        'Authorization', 'Bearer ' || (select decrypted_secret
          from vault.decrypted_secrets where name = 'reports_cron_key')));

-- and read `net._http_response` by the returned id a few seconds later. It
makes real calls to Anthropic, Twilio and Postmark, so give it longer than
whoami. The key is read and sent inside the database and never passes
through a file, a terminal or a chat window.

**A machine is not given the Visibility checks.** Those ask what THAT PERSON
can see. Answered as the service role, which sees everything, they all pass
and say nothing -- the same narrower-question-answered-confidently shape as
`described` keyed on rows and the fence keyed on one number.

The four cron routes take it too (`autoclose`, `maintenance`, `delinquency`,
`clock-texts`), so any of them can be dry-run from here.

### Crew could never have a PIN

038 added the `crew` role and never told `set_staff_pin` or
`verify_staff_pin`, which both still said `('tech','shower')`. So a man added
as Crew reached "pick your PIN" on his setup link and was refused -- the crew
clock's entire sign-in was a door with no key, and no check here could see
it, because none of them ever ran the real functions against a crew row.
The owner found it on his first try. 053 adds crew to both lists and nothing
else.

When a role is added, search the DATABASE for every function that lists
roles (`position('''shower''' in prosrc)`), not just the TypeScript.

### A crew member's phone never rings for a tenant call

"A crew member SHOULD NEVER GET AN OFFICE CALL." The owner read his own
crew setup page say "Calls to the shared line will ring" his number.

`rings()` in `lib/voice.ts` is the rule, and `ringGroup` and `ringStages`
-- the only ways a call becomes a phone ringing -- both go through it: a
clock-only role never rings, WHATEVER is in `forward_to`. Every way of
adding a person (PIN invite, email invite, access request, the People
form) also leaves crew out of `forward_to`, but that is tidiness; the rule
is the filter, because a crew row with a number already exists in the live
data and nothing should have to be cleaned up for the rule to hold.

`crew-ring-check.mjs` holds it. (`ring-check.mjs` is a different thing --
polygon rings for the property line. Writing over it was caught by the
Write tool saying "updated" for a file I thought was new; restored.)

### A web page cannot track a phone in a pocket

The owner's crews swing hammers with the phone locked in a pocket, and play
music or read his texts in between. A browser page gets NO location once the
screen locks or another app is in front -- iOS and Android both enforce it,
and no setting, wake lock or service worker changes that. The ping interval
is two minutes now (it was ten), but that only helps while the screen is
open. The hours are unaffected either way: a shift is a server row from the
tap, and nothing about a locked phone touches it.

All-day location with the phone locked needs an INSTALLED app with the
operating system's background-location permission ("Always" on iPhone, a
foreground-service notification on Android). That is the phase-2 item in the
owner's original brief, and the owner has now said it is required.

### Where are you, then which job, then the clock

The owner clocked in at a job he was nowhere near and nothing asked. The
clock started first and the job was asked afterwards, and nothing compared
the two -- and the clock-in had no position at all, because six seconds was
not long enough for a cold GPS and the press went through without one.

Now `lib/clockin.ts`: Clock In takes a fix (fifteen seconds), suggests the
nearest job, and asks "You're 4.8 mi from X. Clock in there anyway?" when the
job chosen is far. Still never refused. What changes is that it is recorded
-- `shifts.start_metres` (054), `start_fence` 'outside' -- and the lead's
8:45 report says "(off site, 4.8 mi away)" or "(no location)".

**"Far" is its own test, not the fence's "outside".** `readFix` answers
"cannot tell" for any fix vaguer than 500m, which would wave through a phone
plainly five miles away. Far is: even the most generous reading of the fix
-- metres minus its own accuracy -- is outside the site's radius.

Suggesting a site needs a pin on it. On 11 November 2026 two of 114 had one.

### Clock-in is instant; the GPS is already awake

"Guys could have to wait 15 seconds to get clocked in? Should be right
away." The clock screen now runs `watchPosition` while it is open and he is
off the clock, holding the newest fix in a ref -- nothing is sent anywhere
until he clocks in, so it is not tracking somebody off the clock. Clock In
uses that fix if it is under two minutes old; only a screen opened and
tapped in the same breath waits, and then five seconds at most.

### Where they went: the trail

`/trail` (office and admin) draws one person's day: clock-in, every ping,
clock-out, as a line with arrows -- a MapLibre symbol layer placed ALONG
the line, so MapLibre turns each arrow to face the way he went and nothing
here does that arithmetic. `lib/trail.ts` finds the STOPS: eight minutes or
more within 120m, and says whether each was a job site. It does not judge;
"25 min, not a job site" next to a Lowe's on the basemap is the owner's
call.

A fix vaguer than 250m is drawn but never starts or ends a stop -- a cold
start a kilometre wide would otherwise split a morning on site in two.

Nothing ages pings out; the owner wants about three weeks back. A trail
drawn from the web app only has points while the clock screen was open.
The tiles are unreachable from this machine, so a picture of the trail here
needs the style answered locally (an empty background) or the map never
loads and draws nothing -- which looks exactly like a trail with no points.

### The installed app: where it stands

Crew phones: 20 Android, 10 iPhone (owner, 12 November 2026).

Apple Developer Program enrollment was submitted on 12 November 2026 under
**Hudson Yards LLC**, not Larabee Homes LLC -- the owner's choice, so that
is the name Apple shows as the seller on TestFlight and the App Store. An
app can be transferred to another developer account later if that matters.
Enrollment was "being processed" at the time; Apple can take a few days and
sometimes rings to verify the business.

Android needs no store to start: an APK the crew install from a link.

### No position at clock-in: two photos, taken now

A clock-in the phone cannot place needs a selfie (who) and a photo of the
job (where), and the server refuses it without them (`lib/clock-photos.ts`,
055). The photos are uploaded by `/api/clock/photo` into the private
`attachments` bucket at `clock/<staff id>/<server ms>-<face|site>.<ext>` --
the time is the SERVER's, when it arrived -- and the clock-in accepts only
the man's own paths from the last fifteen minutes. That is what stops a
buddy's upload or yesterday's photo; each case has its own check.

The screen opens the camera with `capture` (front for the selfie, back for
the job), so the library is not offered. A browser can be talked out of
`capture` by somebody determined; the installed app is where camera-only can
be enforced. Office sees both photos on the trail list for that clock-in.

`.tsfield input{width:100%}` outranks one class: a hidden file input was
390px wide and pushed the clock screen sideways. `.visuallyhidden` is all
!important for that reason. The phone harness could not see it, because the
panel only exists after Clock In has been pressed with no location.

### The Android app

`apps/mobile`: Capacitor 7, a thin shell around
https://app.larabeehomesllc.com/clock with `@capacitor-community/background-geolocation`.
`apps/inbox/lib/native-location.ts` is the bridge, wired into the clock
screen's ping effect: inside the app the plugin sends a position every two
minutes, locked or not; in a browser nothing changes. Built by GitHub
Actions (`.github/workflows/android.yml`) -- this container cannot reach
dl.google.com, so there is no Android SDK here and no local build. Every
build is signed with `apps/mobile/android/app/pilot.keystore` so updates
install over the old app; before a Play Store release, move to a release key
in GitHub secrets (steps in the workflow's comments). The owner's
instructions are in `apps/mobile/README.md`.

### "Check this" alerts go to the owner, not the crew lead

"Jose would benefit from his guys getting more hours" -- so a check Jose
controls is not a check. `lib/integrity.ts` decides what is worth a look; it
is sent AS IT HAPPENS, by `lib/alert-owner.ts`, to whoever is ticked for
integrity alerts on Crews & texts (`crew_setup.integrity_alerts`, 056) --
Cade Larabee from 12 November 2026. Text, or app notification when the
number cannot be texted; claimed in the ledger first, keyed per event per
person, so each goes once and there is a record of what he was told.

Flagged: a clock-in far from the job, with no location (with or without
photos), on a phone another crew member has used in the last 30 days (the
buddy case, named), or on a phone new to this man; and a shift the clock had
to close. The lead's report still carries the off-site / no-location flags.

**Whose phone** is `lib/phones.ts`: an httpOnly random id per phone, and
`staff_devices` records every man who clocks in on it. That module alone
uses the service role -- crew must not be able to write their own phone
history -- and the clock route still writes shifts as the signed-in man,
which `clock-screen-check` enforces; it caught the first version importing
the admin client into the route.

### The crew get the Android app from a plain link

https://app.larabeehomesllc.com/downloads/larabee.apk -- the GitHub
artifact needs a GitHub login the crew do not have, and this container
cannot download artifacts either (the blob host is refused). So the Android
workflow's last step commits the APK into `apps/inbox/public/downloads/`
on main, and Vercel serves it. `.apk` is excluded from the proxy's matcher:
a man installing it has no session, and the sign-in wall would hand his
phone a login page. The owner has an iPhone, so the first real Android test
is a crew member's phone.

### The iPhone app is the same shell, sent through TestFlight

`apps/mobile/ios` is Capacitor's iOS project around the same
https://app.larabeehomesllc.com/clock, built and uploaded by
`.github/workflows/ios.yml` on a macOS runner -- no Mac anywhere else. Signing
is cloud-managed by an App Store Connect API key (Admin), so the only things to
keep are four GitHub secrets; until they exist each run compiles unsigned and
says "Not sent to TestFlight" at the top, because a skip must not read as a
ship. A monthly run keeps a build inside TestFlight's 90-day life. The owner's
one-time Apple steps are in `apps/mobile/README.md`.

**On iPhone the ping goes by fetch, not CapacitorHttp.** The sign-in cookie is
in WKWebView's own store, which native HTTP on iOS does not read, so a native
ping would arrive signed out and be refused all day without a sound. Android is
the other way round (its WebView is throttled in the background and its native
HTTP shares the WebView's cookies). `native-location.test.mjs` holds both.

### Owner distributions

https://app.larabeehomesllc.com/distributions -- the monthly statement per
investor (normally the 15th), emailed from the app as "<Month Year> Owner
Distribution", and paid through Wells Fargo Business Bill Pay, which allows
$25,000 a day. The breakdown comes from Alex Prieto's email to
cade@larabeehomesllc.com; paste it in from Excel. Bill Pay has no API, so the
screen plans which owner is paid on which bank day (slowest bank first, whole
payments where they fit, nothing over the limit) and records each one paid
with its confirmation number. Paid payments keep their day when re-planned.
The sender's own address is the Reply-To and gets a Bcc of every statement
(`DISTRIBUTIONS_REPLY_TO`, `DISTRIBUTIONS_BCC`, `DISTRIBUTIONS_FROM` override).
A statement once emailed is locked: what was sent is the record. 057 applied
11/16/2026 through the connector.

**One email per owning ENTITY, not per address and not per person** (060,
`distribution_payees.entity`). SHB's 1148 and Cross Creek statements go in one
email, a block each with the property as its heading and a summary on top.
Gabriel Moskow owns Elizabeth City Property LLC (Lot 1 and 125 Franklin -- one
email) and 105 Twiddy LLC (another email, same address); Matt Glebus owns
Beaga LLC (513 Madrin and 412 Bank) and Rentham LLC, separately. Two entities
in one inbox stay two emails. The summary total counts only what is paid: a
property that came out negative pays nothing and is not netted off another.

Each block is headed by the PLACE ("The Retreat at Cross Creek · 4 homes"),
via `placeOf`, never the sheet's long title or the workbook's name -- "Dutch
doors" is the owner's management company, and it appeared beside Conor
Dolan's address as though it were part of it. The logo is
https://app.larabeehomesllc.com/icon-192.png, on a white header.

**A rent agreement is a floor, not an empty-home rule** (061,
`distribution_payees.guaranteed_rent_cents`, `withGuarantee`): every home on the
statement is paid at least the agreed rent -- an empty home in full, a lower
rent topped up (Ben Jackson: $1,148 collected on a $1,250 agreement is $102).
The first version filled only empty homes, so the agreement typed for Ben did
nothing at all. Top-ups are worked out on every read and frozen into the lines
only when the statement is emailed. Reserves held and required are on the
payee (062); "Reserves not met" when none are held or fewer than required.
The editor resets its boxes only when the SAVED statement changes -- keying
on the server's fresh array wiped unsaved typing whenever an owner field saved.

Some owners are paid for empty homes as if let (061,
`distribution_payees.guaranteed_rent_cents`). Those lines and any other
adjustment carry category "Guaranteed rent" / "Adjustment", so the sheet's own
figures are still checked without them and the screen says how much was added.
`lotsIn` reads four digits: Cross Creek's lots are house numbers (3117), and at
three digits every check involving them was blind.

**Bill Pay has two limits, not one**: $25,000 a day AND $5,000 a payment
(064, `distribution_runs.per_payment_cap_cents`). Anyone owed more is paid in
pieces of the cap plus a remainder -- RNMK's $17,204.08 is 5,000 + 5,000 +
5,000 + 2,204.08 -- each its own payment with its own confirmation number,
labelled "payment 2 of 4"; the Pay tab's By owner list says owed, planned,
paid and still to pay for everyone. An owner under the cap stays one payment.

**Nothing paid out may differ quietly from Rent Manager** (065). Every change
made on a statement -- a line added, deleted, re-priced or marked up, a
rent-agreement top-up -- and every payment marked paid is on the **To record**
tab until somebody ticks it as entered in Rent Manager (`changesOf`; the key is
the change itself, so changing it again unticks it). And next month's sheet is
checked against this month as it was left here (`reconcile`): Alex's "Previous
Distribution Owed" is last month's owed (confirmed on the November data), so a
change Rent Manager never got shows as a difference on that owner's statement.
A description changed on its own moves no money and is not listed.

Copies: `distribution_payees.cc_emails` per owner (an accountant) and
`distribution_settings.cc_all` on every statement -- alex@larabeehomesllc.com,
the bookkeeper, from 16 November 2026. Cc, not Bcc.

Reserves (checked 16 November 2026, every November sheet and the sent mail):
no reserve BALANCE is recorded anywhere for any owner. The six Dutch-doors
properties carry a $2,000 "Reserves requirement" line that is never subtracted;
Andrew Habberstad's contract has a $2,500 holdback cap. Reserves live on the
payee, so they carry from month to month until someone changes them.

**Test statements are never the record.** A test send records "Test sent …"
in `email_detail` and leaves `emailed_at` empty, so a test stays editable and
can be sent again. Everything else that freezes on send keys on `emailed_at`.

**Download for Excel** in every owner email is
`/api/distributions/excel?m=&s=&t=`, an HMAC over the month and exactly those
statement ids (`lib/statement-link.ts`, keyed on DISTRIBUTIONS_LINK_SECRET or
the service-role key). No sign-in -- the owner has no account -- and an edited
id is refused. The workbook is written by `lib/xlsx.ts` (fflate, no xlsx
library); money is a number with a currency format, not text.

The month at the top is a picker (4×3 months, the year a button for 4×3
years) with Year to date / a whole year / From–To. A range is
`/api/distributions/summary`: every statement in it added up per property and
per house (`summarize`). Paid out is what was PAID, never the months' "owed"
added together -- that would count every carried balance twice.

**Nothing goes to an owner unchecked without saying so** (066,
`distribution_statements.checked_at/by`). Mark checked is per statement; saving
the statement or the owner's details takes it off again. The send dialog lists
every statement in that email with a tick each, and names any OTHER email the
same inbox gets this month. If any are unticked the only button is "Send anyway,
unchecked", and the server refuses an entity with an unchecked statement
unless `sendUnchecked` is sent. Send-all leaves out every owner with one
unchecked statement -- sending only the checked half would email an owner part
of their month and look complete.

**A payment made in Bill Pay is typed in as it was made** (Pay tab, By owner,
Enter a payment: amount, the day it is paid, confirmation #) -- the
`enter-paid` action, recorded paid at once, with "left" = owed minus paid.
Entering one takes that owner's UNPAID planned payments off, because the plan
was for a total that just changed and left in it would pay them twice; Plan
again schedules what is left (it already plans owed minus paid).

**Reserves move with the statements** (067, `reservesOf`). An expense line
with "reserve" in its description is money put into reserves, not spent: held
after = held before + put in − the part this month's income did not cover, and
that uncovered part (`distribution_payees.reserve_pending_cents`) comes back
when the next statement comes out positive. Andrew Habberstad, Nov 2026:
$2,500 withheld, month $56.10 short → $2,443.90 of $2,500 held, $56.10 from
December. Sending moves the payee's balance on and freezes what went in on the
statement (`reserve_before_cents`). The old "expenses were $X more than its
income" sentence is gone at the owner's request.

**Open in Gmail** (preview bar): a Gmail compose URL with To, Cc and subject,
the formatted statement copied to paste as the body. Gmail does not let a site
fill a formatted body or create a draft without its API, so the paste is the
one step left. Postmark is pending approval and only delivers inside
larabeehomesllc.com, which is why this exists.

**Never SEND email on the owner's behalf** -- not owners, not a summary to
Cade -- until he says the system is bullet-proof (16 November 2026). The
distribution screen sends only when a person presses Send; Claude does not
press it or schedule anything that sends. **Drafts are allowed** (owner, 16
November 2026): Gmail drafts in cade@larabeehomesllc.com, built with
`ownerEmailHtml` (logo as an inline attachment), ONLY for statements marked
checked, and only when he asks. A draft is not a send: the statement is
recorded sent when he presses "I sent it from Gmail". Alex Prieto's
sheets contain mistakes; the screen's against-last-month line and checks are
there so a person catches them before money moves.

### A park layout can be locked, and every version is kept

The Retreat's sixty hand-placed homes came back "distorted everywhere" on 17
November 2026 and were put right by hand again. Two things now stand behind
that work.

**`plan_history` (071)** keeps the version BEFORE every change to
`properties.plan`, by trigger, whoever writes it -- app, connector or SQL
editor. To put a park back, read its rows newest first and write the one
wanted back into `properties.plan` through the connector; that write is
itself kept, so it can be undone too.

**Lock layout** on the park screen saves the layout AS DRAWN -- including
homes dragged in that browser that never reached the server, which on The
Retreat is every drag, because its lots are filed as "1140 Northside Rd,
Lot #02" and the plan files them as "... Lot 2", so `place` matched nothing
-- and sets `plan.locked`. The server then refuses `plan`, `place`,
`unplace`, `row` and `move` for that park, reading the lock from the
database rather than the request, until Unlock. `lock-check.mjs` holds it;
each rule was broken in turn to confirm it is caught.

### Every property has the county's line by default

`properties.parcel_geojson` (made by 025, never filled until 17 November
2026) holds each property's parcel from NC OneMap, the state's statewide
parcel service -- reachable from the database through pg_net and from the
deployment, not from this container. 83 of 99 addressed properties were
filled that day by house number and street, the nearest the pin winning.
`lib/parcel.ts` is the rule and the live lookup: a property opened with no
parcel is looked up then and kept.

**The county's line is the default; a line drawn on the park screen is an
override and wins** (owner, 17 November 2026). The plan route fills the
county's line into a plan that has none and never saves it over one;
The Retreat's and Cross Creek's drawn lines stay, with the county's drawn
under them dashed orange, and **Use the county line** puts the default back.
Every property's map also draws its neighbours' lines within 1.5 km, dashed
purple, so where two parcels meet -- or leave a gap -- is seen.

Two things the bulk run got wrong first, both now in `county-line-check.mjs`:
a lone match was taken without asking where it was (128 Sunflower Ln came
back 347 km away -- the same address in another county), and a parcel found
under a pin was not checked against the house number (609 Foreman Bundy's
pin stands on 472 Okisko's land). Left without a line: the Hertford/
Perquimans addresses whose point lookup came back as a 4 MB page (pg_net's
cap), 1319 S Williams Cir, 609 Foreman Bundy, 130 Evergreen St and Pines
MHP (pins on neighbours), 220-222 N Poindexter, 480 Okisko, 1168 B
Northside, and the two Fayetteville addresses with no pin. The site's own
lookup will try each again when it is opened.

1140, 1142 and 1148 Northside are three county parcels that share their
edges vertex for vertex: no gap, no overlap.

### Private conversations, the record, watched words, and who sees what

The owner, 18 November 2026. All of it in the database first (072, 073),
because a dozen routes write messages and a rule kept in routes is the rule
the next route forgets; `record-check.mjs` runs both migrations against a
real Postgres as three people, and `privacy-check.mjs` holds the app's half.

**Private** (`conversations.private_to`): a restrictive row policy, so it
narrows every existing way of seeing a conversation -- its messages, notes,
calls and voicemails go with it. Anyone may make one private to themselves
and named people; whoever has `staff.reads_all_dms` (Cade) always sees it.
It is for SIDE conversations -- Natashia and Hannah, or Natashia and her
husband on the company line -- so they do not clutter Sam's inbox. **A
maintenance conversation is never private** (073): refused if tried, and a
private one re-filed as maintenance becomes shared again. Notifications go
through `mayHear` in `pushToStaff`, because a push carries the first words
of the message and is sent with the server's key, which skips row policies.

**The record** (`message_record`): every text, note and team-chat message
as written, every edit, every deletion -- by trigger, 391 rows backfilled.
It cannot be updated, deleted or truncated by anybody, superuser included.
Cade reads it at https://app.larabeehomesllc.com/record

**Watched words** (`watch_words`, `watch_hits`): whole words, case ignored,
every regex character escaped. A hit makes the database call
`/api/watch/alert` with the reports key from Vault, and the route sends Cade
an app notification, claimed first so it goes once. He chose app
notification over text.

**Who sees what** (`staff.hidden_areas`): on the person, not the role --
Alex and Natashia are both Office and only Natashia has distributions, pay,
trail and investors hidden. Refused in the proxy (pages and APIs), left out
of the header, and refused in the rows by restrictive policies. Set on the
Permissions tab of https://app.larabeehomesllc.com/people?tab=permissions --
never in a migration, so a re-run cannot put back something since shown.

**Addresses**: there is no Google key, so the address box and the aerial
preview answer from NC OneMap's parcel points and Esri imagery. A property
whose address matches no parcel is offered same-street parcels in the same
town on its map ("Is it one of these?") -- Serenity's 101 Buena Vista Rd is
the county's 218 Buena Vista Rd, still in the seller's name. Choosing one
posts to `/api/properties/[id]/parcel-choice`; `/parcel` is the older
parcel-number lookup and was very nearly written over by this one. **Check a
file does not exist before writing a new one** -- this is the third time.

**A server left running serves the build it started with**, again: every
`next start` after the first one failed to bind and said nothing, so two
rounds of screenshots and a "baseline" phone check were all the first
build. Find it with `ps aux | grep next-server` and kill it by pid.

### The man who never clocks in (072)

"He is just very bad with phone." Three ways his hours get on the record
without him pressing anything, all marked on the shift (`start_how`:
self / auto / lead / office, `started_by`, `end_how`, `ended_by`) and on
Friday pay, and each one texted to the owner:

- **His phone** (`lib/auto-clock.ts`, ticked per man on Crews & texts): the
  installed app watches all day, judges every fix ON THE PHONE against the
  job-site pins and throws it away; three minutes standing at a site inside
  the working window clocks him in AT THE MOMENT HE ARRIVED; 45 minutes clear
  of every site clocks out AT THE MOMENT HE LEFT. Nothing is sent before the
  clock-in. Only a shift the phone started is ended by the phone.
- **His lead** ("Your crew" on the clock screen, `for-in` / `for-out`): at
  NOW, with the lead's name and the lead's position on it.
- **The office** ("Enter Hours" on Timesheets, `lib/office-hours.ts`): a
  whole day, typed in Eastern wall-clock time, refused if it overlaps.

**The trigger in 072 shut a hole that predated all of it.** 038's update
policy let a crew member write any `started_at`/`ended_at` on his own shift
straight through the API -- a timesheet anybody could write. `shifts_guard`
now sets the time to now() for everybody but the office and the service
role; the one exception is the phone's own clock-in/out, bounded to 35 / 50
minutes back and only for a man ticked for it. `auto-guard-check.mjs` runs it
in a real Postgres AS THE `authenticated` ROLE -- as the superuser the row
policies do not apply, and "a lead cannot clock in a man not on his crew"
passed for that reason alone on the first run.

Leads cannot read `crew_setup`, so "is this my man" is `leads_crew()`, and
the screen's list is `my_crew()`; both security definer, both narrow.
`started_by`/`ended_by` are deliberately not foreign keys: a third link from
shifts to staff would make every unnamed staff embed on shifts ambiguous.

### A thing you have to hold open is not a thing you can refer to

"Didn't we talk about not having notes as a running list in the messages
portion but something easily referenceable? It should be in the right hand
pane ... you should be able to reference the notes easily while typing back
to the tenant or vendor." He asked twice.

Everything about the notes was already right: all there, newest first, the
right author on each. The fault was geometry. They lived in a dropdown off
the thread header, which covered the thread, shut when anything else was
clicked, and **could not be open at the same time as the box you type in** --
which is the whole of what he asked for. Same family as the single-wide you
cannot grab: present, correct, and unusable.

So `NotesRail` is a column beside the messages with the composer under BOTH,
and that last part is the entire mechanism. On a phone there is no beside --
390px cannot carry two columns, and a separate screen is worse than the
dropdown because it takes away the message you are answering -- so the same
markup, in DOM order after the messages and before the composer, collapses to
one band. Two layouts, one component, no second implementation to rot.

Notes came OUT of the timeline. The comment defending them being inline said
context is most of what a note means, which is true and was not the question.

`notes-pane-check.mjs` asks it in a browser, because two rectangles is not a
thing a type checker or a data test can see. Every check was broken in turn.
**Three of the first faults tried were no-ops**, and they are worth more than
the checks:

- Removing the band's `max-height`, and removing the row's height
  constraint, do NOT push the composer off a phone. `.threadbody` is a flex
  column whose `.msgs` is `flex:1 1 0`, so the messages give way and the
  composer cannot leave the column. Anyone testing that check against those
  faults concludes it is asleep when it is not.
- What that check is really for is the rail **leaving the flow** --
  `position:absolute`, which is the old `.notesheet` coming back. That is
  also the realistic regression: the thing this change removes is exactly
  what somebody would re-add.
- `flex:0 0 17rem` does not push a 390px page sideways, because in a column
  that basis is a height. It takes `min-width:30rem`.

And the fixture was wrong before it was right. `.split` with one child puts
the thread in the column sized for the LIST -- 432px, messages crushed to one
word a line. Twelve checks passed on a shape nobody will ever see. **A rail is
exactly the kind of thing that is fine in a pane of one width and ruinous in
another**, so the fixture now carries the list column it needs to be real.

### Three hundred findings about a page that had no stylesheet

`phone-check.mjs` reported every control on every screen as too small to tap,
in both themes, at all three sizes. It read as the entire application being
broken on phones. Nothing was broken: a `next start` from an earlier build was
still holding port 3100 and handing out a CSS chunk a later build had
replaced. **An unstyled page is all browser defaults** -- every link a 17px
line of text, nothing padded -- so every rule fired on nearly every element.

This is the already-written-down rule with a new consequence: a server left
running serves the build it started with, and `pkill -f "next start"` matches
the shell running it, so kill by pid. What is new is that the harness had no
way to say so. It now asks whether `--page` resolves on `:root` -- defined by
`globals.css` and by nothing else, asked of the cascade rather than of the
`<link>`, because a stylesheet that 404s is still linked -- and on a page
without it says that, once, and measures nothing. Confirmed by pointing the
harness at a server serving valid HTML with no stylesheet: 144 says-so lines
and zero derived findings, where before there were hundreds of wrong ones.

**Worse than no harness, because the real finding is in that list too** --
there were four, on `/rentmanager` and `/setup` at 320px, invisible under the
noise.

### Pro from 19 November 2026, and what it does not change

The free tier sent "you have used 90% of Fluid Active CPU" with eleven days
of the month left, under the sentence "your projects will be automatically
paused". On this account that is the shared line not answering tenants, the
crew unable to clock in, and the distributions screen dark -- so the answer
was not to shave CPU, it was to stop having a cliff. Upgraded.

**What was burning it was one job.** `clock-texts` is woken by pg_cron every
five minutes, 8,640 times a month; everything else scheduled comes to 274.
So 97% of the scheduled load is the waker, and the hours it covers are
07:50 to 21:00 Eastern Monday to Saturday -- every overnight and every
Sunday wake does nothing at all. On Pro that is a bill rather than a cliff,
and the trim is still worth doing. It is NOT done yet, because the hours it
could skip depend on the times set on the Crews & texts screen, and a window
hardcoded in cron drifts silently out of step with a table somebody edits --
which is this file's oldest fault in a new place.

**What Pro unblocked:** `/api/cron/maintenance` is hourly (`25 * * * *`).
It had been daily only because daily was Hobby's limit, which is why
clearing the Rent Manager backlog took three sweeps by hand. Hourly, it
keeps itself straight.

**What Pro does NOT change, so nobody simplifies it away:** the database is
still the right scheduler for anything that happens at a time of DAY.
`vercel.json` crons are UTC and cannot follow daylight saving, so "8:45
Eastern" and "10am Eastern" are still pg_cron's job, exactly as before. The
plan lifted a frequency limit; it did not give `vercel.json` a time zone.

And the method, which is the point. `PLAN` in `plan-check.mjs` is a claim
about somebody else's billing page, and the file enforcing the Hobby rule is
the last place that would notice it being wrong: set it to "pro" while the
account is still Hobby and the harness goes quiet exactly when it is needed,
the hourly cron ships, and **every deployment is refused until somebody
reverts it**. So it was not taken on the owner's word, or on a label, or on
`ssoProtection` being enabled.

**The hourly expression went to the feature branch first and Vercel's
PREVIEW build was read.** A preview that fails costs nothing and blocks
nothing; a preview that succeeds is the account answering the only question
that matters -- not what plan it says it is on, but whether it will accept
the schedule. It came back READY, and only then did it go to `main`.

Do that again before changing that word. The same trick works for anything
the plan gates: ask the preview, not the invoice.

**Samantha Graber's $10 is a test, not a debt** (owner, 22 November 2026).
She is a test tenant in Rent Manager kept owing a small balance so the
delinquency emails can be seen to go out. She is left out of the morning
report entirely, list and totals (`TEST_TENANTS` in `lib/delinquency.ts`).
He asked once and she was still in the next morning's email because the
reply offered him a choice instead of doing it -- when the owner says what
a thing is for, act on what that means rather than asking him to say it
twice.

### A park's address is not always the park's land

3 December 2026: Cross Creek's map showed its line round a corner lot, with
every home outside it. The 17 November bulk match took "1800 Pamalee Dr" to
parcel 0428-48-2640 -- a lot at the entrance -- while the homes stand on the
unaddressed parcel behind it, 0428-48-3390 (both TWB Real Estate LLC). Cross
Creek had no drawn line, so the county "default" won. The homes never moved.

`holdsHomes` in `lib/parcel.ts` is the rule now: a county parcel is a park's
default line only when at least 60% of its homes are inside it, checked on
the stored parcel and before a fresh lookup is kept. A park with no homes yet
still takes the county's line. The wrong parcel was cleared from Cross Creek
and from the separate "1800 Pamalee Dr" record.

Also: **Cumberland County's `gisacres` in NC OneMap are wrong by orders of
magnitude** (0.00001 for a house lot), so acreage from that county means
nothing; the outlines are right.

### A property line changes only when the owner changes it

"I don't want the property lines changing unless I expressly state it" --
3 December 2026, after Cross Creek's line was swapped for the wrong county
parcel. It happened because the line on screen had never been SAVED: it was
the map's own drawing, so the plan had no fence and counted as "not drawn",
and the county fill took the gap.

Three rules now, held by `line-kept-check.mjs`:

- **The server keeps a saved line** (`keepLine` in the plan route). Every
  ordinary save and every lock writes the stored `fence`/`fenceFrom`/`pin`
  back over whatever came in, unless the request says `lineChange: true`.
- **Only three presses say that**: Save this boundary, Use the county line,
  and the county lookup the owner starts. `lineIntent` is set at those three
  and nowhere else.
- **A line on screen but never saved is saved once, as shown**
  (`fenceFrom: "kept"`), from the plan as the server sent it, after the map
  has finished drawing -- so what the owner has been looking at becomes the
  record instead of a gap a default can fill. And the county's line is only
  ever filled into a park with no homes on it yet.

### Two answers to "why is the address not set"

The owner photographed the dashboard: 324 maintenance items, nearly all
headed **Address not set**, most dated six weeks back. "Why are these not
tagging the appropriate address and tenant contact?" Two separate faults,
and only one of them is about addresses.

**The address half is settled and is not a bug.** Rent Manager's
`/ServiceManagerIssues` carries no PropertyID, UnitID or TenantID and
refuses those embeds, so a pulled issue cannot be placed -- which this file
already says. What the numbers add is how completely the EMAIL path solves
it: of the requests that arrived by API pull, 244 of 312 have no lot; of
the ones that arrived by email, **10 of 10 do.** The forward is not a
nice-to-have, it is the only thing that knows where a request came from,
and it works now.

The tenant half is the same cause. 325 maintenance conversations have 325
DISTINCT contacts -- every pulled issue minted its own, 246 of them with no
name, and exactly one of the 325 tied to a lot. Nothing is mis-linked; the
pull never said who the tenant was either.

**The second fault is why the list was unreadable, and it was ours.**
Reconcile closed the CONVERSATION and never the work order under it, so all
324 sat at `new` while 27 threads were open -- and the dashboard counts
work orders. The office had been reading six weeks of finished work as the
live queue. The oldest shape in this file: two rows have to agree and the
screen reads the one nothing was updating.

Three things that only running it could say:

**`work_orders` has `completed_at`, not `closed_at`.** The first draft
copied the conversation's patch. Checked against the schema.

**`completion_needs_evidence` refuses a `done` job with no completion photo
and no waiver**, so every write bounced. The constraint is right and was
not weakened: a Rent Manager close has no photographs but it does have a
statement of where the answer came from, and that is what the waiver field
is for. The job now records the same sentence the thread does, from
`closedReason`, extracted so two rows cannot drift into two stories.

**The route reported that refusal into `closeError` instead of throwing**,
which is the only reason it cost one round rather than being a mystery. The
"report what it actually got" habit paid for itself again.

`rm-close-check.mjs` holds all of it (19 checks, six new, each broken in
turn and seen to fail). Its slice runs to the end of the `if (issue.closed)`
block by brace matching, not the fixed 900 characters the older checks use
-- the anchor-past-its-own-block fault, avoided deliberately this time.

The backlog was then swept in one pass with the same write the cron makes,
rather than left to converge over a day of hourly runs: 324 live jobs down
to 29, of which 14 know their lot and 15 are pulled requests from before
the forward worked.

### An investor found only by the company's name

"I am searching Asli's name under the search bar under investors for her
Artun properties and nothing is coming up. That is concerning."

Nothing was lost. Artun Investments LLC owns eight homes at Cross Creek,
every sale against the right lot, the signed sixteen-document pack on the
owner's page. **The search selected `id, name` from `owners` and matched
`name` alone**, so the one word she is known by matched nothing -- and a
search that finds nothing looks exactly like records that are not there.
On an investor that is the worst possible way to be wrong.

A company name is what the LLC is called. It is not what the person who
answers the phone is called. Owners are now found by `legal_name`,
`contact_name`, `statement_email`, and by the name and address their papers
were SENT to -- all as aliases, so the entity still wins when somebody types
the entity.

**Her name exists in exactly one place in the database, and it is the
signing request's `to_email`.** The owner row has NULL contact_name and NULL
statement_email, and she signed as the company, so "Artun Investments LLC"
is the whole of `name`, `to_name` AND `signed_name`. So the search reads the
address papers went to -- a fact already recorded -- and does NOT write
"Asli Rustemli" onto the owner, which would be a name guessed out of an
inbox. Filling in her contact details is the owner's to do, and
`statement_email` especially, because that column decides where distribution
statements are addressed.

`owner-search-check.mjs` holds it, and the check that gives it teeth is the
one that takes the papers away and requires her to become unfindable again:
without it, "typing asli finds Artun" would pass with the fix removed.

`fold()` turns every non-letter into a space, so `rustemli_asli@yahoo.com`
is the four words `rustemli asli yahoo com` and `asli` is a word in its own
right. Asked explicitly, because that lives in one line of `fuzzy.ts` and
nothing else here would notice it changing.

### display:flex on a <td> takes the cell out of the table

Same screenshot: "the formatting here is incorrect .. seems like something
is under 'Read the signed copy' but it won't interact."

`.sentacts` is a table cell and the stylesheet laid it out as a flex
container. A cell told to be flex stops being a cell: it leaves the row's
column grid and the browser wraps it in an anonymous cell to keep the table
well-formed. Everything still READS correctly -- every cell present, every
string right -- which is why nothing caught it. What breaks is drawn, not
stored: **the cell no longer shares its siblings' bottom edge, so the line
under the row arrives in two pieces at two heights**, and the strip between
them looks like part of the button and is not one.

The flex goes on a box INSIDE the cell. The cell stays a cell.

And the lesson about the harness, which is the better half: the first four
rules measured display, column alignment, where a press lands and whether
the control sits inside its row -- and **only the display one failed. The
layout checks all passed on the broken page.** The thing he could actually
see had to be measured directly: every cell in a row must share one bottom
edge. Looking at the rendered picture is what found that; reading the
measurements a second time would not have.

### The CRM that was all data and no door

"Does the app have a place where i can track new leads of potential
houses/properties we are trying to buy/cold calling/built in crm" — and the
answer was almost yes. `mhp_owners` held **3,575 North Carolina park owners**
with mailing address, parcels, acres, assessed value and an out-of-state
flag; `mhp_parcels` held 6,267 county parcels; and `mhp_leads`, `mhp_touches`,
`brokers`, `broker_listings`, `broker_touches` and `acquisition_settings` were
all there, all empty, with stage and touch-kind constraints already written.
**Not one line of TypeScript referenced any of them.** The sourcing was done
and the working end was never built.

So `/buying` is the door: the owners being worked, sorted by what is owed
soonest, and the county list behind them to find more. It is on the header,
because the lesson of Jobs is that a screen nobody can reach is the same as
no screen.

**`mhp_owners` had row level security turned OFF, and `anon` held SELECT,
INSERT, UPDATE, DELETE and TRUNCATE on it.** The anon key is in the browser
bundle by definition, so 3,575 owners' names and addresses were readable by
anyone who opened the page source, and the table was emptiable by the same
person. Every other acquisitions table had been given RLS and an office
policy. The one with the data in it was missed — and nothing would ever have
said so, because the app reads it with the service role and works either way.
**A table with no policy and no screen is a hole nobody trips over.** 077
closes it, and asks afterwards whether it closed rather than taking the
absence of an error as an answer.

`mhp_leads.owner_key` is deliberately **not** a foreign key: the owner table
is bulk-loaded and will be reloaded, and a cascade would take the stage, the
phone number and the notes with it. So the route asks whether the owner
exists instead — a lead filed against a mistyped key is one no screen will
ever show again, which from the chair is indistinguishable from the save
having failed.

**Three functions asked one question three ways, and the screen said so.**
The park that had said no sat at the top of the call list flagged *Overdue*,
while the count in the heading beside it said one call was owed and meant a
different row. The sort asked "has this date passed", the badge asked the
same, and the count asked "is a call owed". Each was defensible alone.
`dueFor` is the one function now and all three read it; settled stages sink
below even the untouched owners. **None of the fifty-two checks found this.
Looking at the rendered page did.**

What the county records actually contain, since reading them cost a round
each: `earliest_sale` is free text and **1/1/1900 is the register's shrug**,
not a date — print it and an owner has held the park for 126 years; 1,467 rows
say nothing. `mail_city` sometimes carries the whole tail
("BLOOMFIELD HILLS MI 48301-1722") with `mail_state` and `mail_zip` as empty
strings, so joining the four fields gives a trailing ", , ". `sites` is a pipe
list whose entries are often just a comma.

Two traps the harness itself taught:

**The obvious fault was a no-op.** `dueOf` compares YYYY-MM-DD as strings, and
a check written against "somebody swapped that for `new Date(d) < new
Date(today)`" passes with the fault applied — both parse to UTC midnight and
sort identically. The fault that is real is reading the CLOCK instead of the
argument, and only a day far from the real one can ask it: past relative to
the `today` handed in, future relative to now. Same family as the
assistance-animal rule and the rate rule.

**`leads.ts` was the wrong name and the Write tool did not stop me**, because
nothing by that name existed. `leads-pull.ts` did, it is about people wanting
to RENT, and it already exports a type called `Lead` — one letter from
`leaks.ts` on the other side. Renamed to `buying.ts` with `BuyLead`. The rule
in this file is "check a file does not exist before writing a new one"; the
rule it needed is **look at the names NEXT to the one you are about to use.**

And the one the phone found: `.buyname`, `.buystar` and the `tel:` link
measured 157x23, 28x21 and 92x16 — all under the 30px floor, all invisible to
every other check. `phone-check.mjs` now loads `/buying`, and
`stub-supabase.mjs` carries four owners and three leads, interleaved so the
wrong answer is a different answer: an overdue live one, a starred one with
nothing owed, a settled one a month "overdue", and one nobody has touched.

### One screen runs the repairs, and one repair is one ticket

https://app.larabeehomesllc.com/jobs is the maintenance desk (28 December
2026): **Needs attention**, **In progress**, **Completed**. `lib/desk.ts` decides the
ONE next step for a repair and which tab it sits in, and the list, the open
job and the Messages thread all read that one function. Do not write a second
answer to "what does this need".

116 Tiff Ln was on the books twice: Rent Manager's email opened a ticket, and
**Create ticket** always opened another. The office typed the vendor in, he
was not on file, so nobody was saved, the sheet closed, and nothing said so.
Now a conversation with an open ticket offers **Open work order**, a vendor can be
saved with no number (`none:<uuid>` in the phone key), and two tickets for the
same fault at the same home offer **Combine into one**. Combining cancels the
second and carries its people, dates and photos across; it never deletes, and
it never goes by tenant, because one tenant's tickets can be different faults.

**A person presses every text.** Nothing on the desk texts a vendor or a
tenant by itself. The job is claimed first, and if the text is refused the job
goes back to how it was and the screen says so.

`work_order_events` (078) is a job's history: readable with the job, written
only by the server, changed by nobody. Supabase's default grants gave the
service role UPDATE until the migration revoked it, which only running it
against a real Postgres with those defaults showed.

**A card above the messages takes the messages' room.** The "which home" card
squeezed a conversation to twenty pixels and spilled it under the reply box.
It is one line until pressed.

**One request can hold two repairs.** Michelle Griffin's "Smoke Decter
,ceiling has wet spots" was one ticket, which can only be given to one person.
`lib/split.ts` offers the split and a person presses it: each problem becomes
its own ticket at the same home, with its own trade, urgency and vendor, and
the tenant's whole words go in every history. The word "and" is not a sign
("Living room and kitchen floor falling in" is one floor).

**A picture sent to the owner uses invented names.** The stand-in had a real
tenant's name and no home on the conversation, and the owner read the picture
as that tenant's record with its address missing. He was right to.

**A repair arranged by phone still goes on the ticket.** David had been to
116 Tiff Ln once, arranged by phone, and the only choices were "give it to
him" (which came straight back, because his day had passed) and "finished".
**Visited, work incomplete** records who went and when, and must leave either a
day they go back or a day to follow up (`work_orders.follow_up_at`, 079); on
that day the job returns to Needs attention. A follow-up reminds the office and
texts nobody. Any step that moves the job clears it.

What was wrong (`finding`) and the cost are asked when it is finished, never
while it is out: "i dont know what the issue was yet or how much it will be".
Earlier repairs at the same home are listed on the job with both.

**An open form is not a saved one.** The owner opened "Been out, not
finished", which came up already filled in, had written "David went to site"
as a note, and asked where it went. Nothing had been saved. A form that is
open says **Not saved yet**, its button says what it records ("Save visit by
David Peede"), and once saved the list moves to the tab the job is now in and
the line at the top names it.

**The wording is professional, and one thing has one name.** "underway is too
informal" (28 December 2026). The record is a **work order** everywhere a
person reads it, never a ticket or a job. Statuses are Reported, Assigned,
Scheduled, Visited, Awaiting parts, Completed. A new label follows these.

**Every search goes through a matcher that forgives, and says when it did.**
"Lot 48" did not find "Lot #48" on any screen. `lib/find.ts` compares a number
as a number, however it was written (`#48`, `Rd48`, `048`), and never guesses
at one: lot 49 is another family. Misspellings, the searcher's or the
tenant's, come last under **Close spellings**. Open work orders come before
completed ones in every order, and an open emergency before everything.

### Seven places across the top, whatever is built next

"i dont want the top bar getting too crowded" (28 December 2026). Cade chose
**Group by area**: Home, Messages, Maintenance, Tenants, Properties,
Investors, Crew. Settings and Record are under the initials at the top right.
**A new screen goes in the menu of the area it belongs to**, in `lib/nav.ts`,
never beside the seven; `nav.test.mjs` fails on an eighth. `who` on each page
must say what the page's own redirect says, and the test reads the pages and
compares, because the bar used to offer field staff screens that sent them
back to the inbox.

A menu with one page left for somebody is shown as that page by its own name,
so **Tenants reads "Leasing" until Collections or Evictions is on main**. On a
phone a tap on a heading opens its menu; with a mouse, hovering opens it and a
click goes to the first page.

**A home is typed, never picked from a long list.** The work order form had a
browser list of every address; typing "Tiff" in it jumped to the first T and
looked chosen, so the repair was about to go on The Retreat (29 December 2026).
`HomeSearch` is the one way to choose a home: type, press the match, and it
shows as chosen with Change beside it. Open work orders already at that home
are listed under it. Likewise **a form opened by mistake never takes away what
was there before it**: the vendor list stays while a new vendor is typed.

**A work order's title is the office's to correct; what was reported is not.**
`retitle` in `lib/desk.ts` puts the reported title and words in the detail and
the change in the history. Writing `summary` alone does nothing on a Rent
Manager request, because `jobTitle` reads the title out of the email first.

**An employee is not a vendor.** The people we send work to are `contacts` of
two kinds: `vendor` (an outside company, who invoices) and `tech`, shown as
**Employee**, who never sees the word invoice in a text or on their page. Both
are `WORKERS` in `lib/workers.ts`; ask for that list, never for `vendor` alone.

**More than one person on a work order** (082, `work_order_helpers`).
`assigned_vendor` stays the main person; anybody else is a row beside them with
a link of their own, so what they send is under their own name. Every route a
link opens asks `onJob`.

**What the app texts by itself, and nothing else** (083, `lib/visit-flow.ts`).
The owner asked for these on 29 December 2026: a reminder 45 minutes before a
visit to the tenant and to everybody going; word to everybody going that a
visit is off; and the texts that settle a new time. Every other text is still
pressed by a person. The visit text ends "Reply 1 to confirm, or 2 to cancel
this visit", then why (1 gone, 2 another time, 3 something else), then a link
to choose a five-hour window. **Nothing is scheduled until the person going or
the office confirms the window**, and the app never closes a repair because a
tenant said it is gone. An answer is read against the LAST question asked, and
anything unclear changes nothing and is a message for a person.

NUMBERS, never the word cancel: CANCEL, END, QUIT and STOP make the carrier
block every later text to that tenant. If somebody types it anyway the visit
still comes off, and the office is told to call.

A visit's reminder is claimed in `visit_texts` before it is sent, keyed on the
visit's own time, so a moved visit is reminded again. `visit-flow-check.mjs`
runs the whole exchange through the real routes with a stand-in carrier
(`fake-twilio.cjs`); how to start it is at the top of the file.

**A tenant taps, and does not type.** "a lot of these people are terrible at
texting" (29 December 2026). Every text about a visit carries one link,
`/visit/<token>`, with large buttons, one question on a screen; the typed 1, 2
and 3 still work beside it. Opening it answers nothing, because phones open
links to draw a preview. Every answer names the visit it was given about, so an
old page cannot cancel a new visit, and a double tap cannot reach the next
screen's buttons.

**No answer after two hours, and whoever is going is asked to call**
(`chaseQuiet`), once for each visit, between 8 AM and 8 PM. It is woken by the
crew clock's timer, `/api/cron/clock-texts`, because the visit timer only runs
near a visit. The visit STAYS ON, the work order goes to Needs attention, and
the 45-minute reminder tells the person going to call first. What came of the
call is `calledTenant`, one function for his page and the office's.

**Maintenance staff see every work order and no money** (084, 30 December
2026). The Maintenance role (`tech`) reads all work orders, view-only, and
creates projects and writes scopes of work. It never sees an invoice, a cost
or a project budget: `canSeeRepairs`, `canScope` and `canSeeBudget` in
`lib/roles.ts` are the rule for the screens and routes, and 084 is the rule
for the rows. Approving a project stays with the owner.

**Asking for a sign-in link must never make a login.** Dana pressed "Email me
a link" before he was staff. Supabase quietly made him a login with nobody
behind it, that login then blocked adding him, and the link itself opened an
empty form because `/login` never read its `?code=`. The link is read now,
`shouldCreateUser` is false, and `lib/new-login.ts` takes up a login that has
no staff row. Supabase's built-in mail sends about two an hour for the whole
company; a sender of our own under Auth, SMTP is the cure.

### An alert sent to nobody

Every maintenance request alerted its team, and the four teams have never had
a member, so it alerted no one while an ordinary text reached the office
(found 30 December 2026). `whoHears` in `lib/push.ts` decides now: a team with
nobody on it means the office, and whoever has `reads_all_dms` (Cade) always
hears. `alerts.test.mjs` holds it.

https://app.larabeehomesllc.com/alerts is where a phone is set up and tested;
the setup check says whether Cade's phone is registered. On an iPhone alerts
only work from the Home Screen app, which has a sign-in of its own: use the
password there, because an emailed link opens Safari instead. "On" means the
server kept the device, not that the browser thinks so.

**Maintenance staff run work orders; the office keeps the wording and the
money** (30 December 2026). Dana, Jay and William sign in as Maintenance. They
pick a work order up, assign it, schedule it, finish it and create one.
`TECH_STEPS` in `lib/roles.ts` is the list: cancelling, reopening, combining,
splitting, retitling, priority and cost are the office's. Somebody who is both
a sign-in and an Employee contact picks up as the EMPLOYEE (`workerFor`, by
name), because that row has the reminders and the link.

**The history cannot be removed** (085). A work order cannot be deleted by
anybody, nor a line of its history or of `audit_log` changed: deleting the work
order used to take its history with it. Cancel is the only way to put one away.

**Tenant communication stays on the company number.** Nobody going to a repair
is given a tenant's number, in a text or on a screen. **Call** rings their own
phone first and joins the tenant when they press 1 (`lib/tenant-call.ts`,
`/api/twilio/voice/out`); the tenant sees the company number and the history
says who called and how it ended. `tenant-call-check.mjs` runs it.
