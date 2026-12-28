/**
 * Parser regression tests.  Run:  node lib/__fixtures__/parsers.test.mjs
 *
 * Fixtures mirror the real provider templates with resident details replaced.
 * The labels and layout are what matter and are reproduced exactly.
 */
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import ts from "typescript";
import { RENT_MANAGER, RENT_MANAGER_FORWARDED, VOICEMAIL, VOICEMAIL_BLANK, ZILLOW_FIRST, ZILLOW_REPLY, SQUARESPACE,
         SQUARESPACE_NO_CONSENT, SQUARESPACE_DECLINED, SQUARESPACE_MAINTENANCE,
         COURT_FILING } from "./samples.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, "..", "parse-email.ts"), "utf8").replace(/import type .*\n/, "");
const js = ts.transpileModule(src, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { routeEmail, parseCourtFiling, isCourtFilingEmail } = await import("data:text/javascript," + encodeURIComponent(js));

const rm = routeEmail(RENT_MANAGER);
const fwd = routeEmail(RENT_MANAGER_FORWARDED);
const vm = routeEmail(VOICEMAIL);
const blank = routeEmail(VOICEMAIL_BLANK);
const za = routeEmail(ZILLOW_FIRST);
const zb = routeEmail(ZILLOW_REPLY);
const sq = routeEmail(SQUARESPACE);
const sqNo = routeEmail(SQUARESPACE_NO_CONSENT);
const sqDecl = routeEmail(SQUARESPACE_DECLINED);
const sqMaint = routeEmail(SQUARESPACE_MAINTENANCE);
const cf = parseCourtFiling(COURT_FILING);
// Nothing reaches this router by accident: every message arrived through a
// Gmail filter somebody wrote. So an unrecognised sender opens a thread --
// the filter was the decision about what matters, and second-guessing it in
// code is how a tenant who wrote a paragraph instead of using the portal
// vanished without trace.
const plain = routeEmail({
  from: "Winston Miller <winston@example.com>", to: "info@larabeehomesllc.com",
  subject: "Gate code", messageId: "<n@x>",
  text: "Hi, the gate code stopped working for me. My number is (386) 983-1466.",
});
// Mail that exists only to administer the pipe is still dropped. A thread per
// forwarding retry is how an inbox becomes unusable.
const noise = routeEmail({
  from: "forwarding-noreply@google.com", to: "x@y.com",
  subject: "Gmail Forwarding Confirmation", messageId: "<g@x>", text: "code 12345",
});

const checks = [
  ["Rent Manager TWA routes to maintenance", rm?.category === "maintenance"],
  ["tenant 'Doe, Jane' renders as 'Jane Doe'", rm?.name === "Jane Doe"],
  ["reads the 'Number:' label, not 'Phone:'", !!rm?.phone?.includes("555-0100")],
  ["unit comes from the subject line", !!rm?.unitHint?.includes("Lot #51")],

  /* FORWARDED, which is how every one of these has actually arrived.
     Rent Manager writes the number as a link and the client that turns
     HTML into text leaves the href behind: "5555550100 <(555)%20555-0100>".
     `field` handed back the whole line, twenty-two digits, which
     `isValidPhone` correctly refused -- so a tenant who HAD given us
     her number arrived with none and nobody could ring her back. */
  ["a forwarded notification still routes to maintenance",
    fwd?.category === "maintenance"],
  ["the number survives the client turning it into a link",
    fwd?.phone === "5555550100",
    () => `got ${JSON.stringify(fwd?.phone)} -- the href must not come with it`],
  ["and it is the tenant's number, not the one inside the link",
    !String(fwd?.phone ?? "").includes("%20")],
  ["the lot still comes off the forwarded subject",
    !!fwd?.unitHint?.includes("Lot #45")],
  ["the forwarded header does not become the tenant",
    fwd?.name === "Jane Doe"],
  // Regression: \s* after a colon matches newlines, so an empty "Assigned To:"
  // used to reach across the blank line and capture "Tenant: Doe, Jane".
  ["empty 'Assigned To:' does not capture the next field",
    !rm?.summary.includes("Doe, Jane")],
  ["voicemail routes by mailbox name", vm?.category === "current_tenant"],
  ["caller number parsed from subject", vm?.phone === "+15555550100"],
  ["provider transcript is carried through",
    !!vm?.summary.includes("kitchen faucet is still dripping")],
  ["[BLANK_AUDIO] still opens a thread", !!blank],
  ["[BLANK_AUDIO] is labelled, not shown as a transcript",
    !!blank?.summary.includes("no speech recorded")],
  ["an ordinary forwarded email opens a thread", plain !== null],
  ["it is a conversation, never a job -- prose is not a work order",
   plain?.category === "other"],
  ["the sender's name comes from the display name, not the address",
   plain?.name === "Winston Miller"],
  ["and the address is kept", plain?.email === "winston@example.com"],
  ["a phone number in the body is picked up, so it merges with their texts",
   !!plain?.phone?.includes("983-1466")],
  ["the subject becomes what the office sees first", plain?.summary === "Gate code"],
  ["a forwarding confirmation is not somebody writing to us", noise === null],

  // Zillow arrives in two templates: first contact uses "<Name> says:",
  // follow-ups use ALL-CAPS block labels with the value on the next line.
  ["Zillow first contact parses the name", za?.name === "Renter Name"],
  ["Zillow first contact parses the property",
    !!za?.unitHint?.includes("1140 Northside Rd")],
  ["Zillow follow-up reads RENTER'S MESSAGE block",
    !!zb?.summary.includes("co-signer")],
  ["Zillow boilerplate is stripped from the thread",
    !za?.raw.includes("Zillow, Inc.") && !za?.raw.includes("federal Fair Housing Act")],
  // Zillow anonymises renters: there is no phone number to text, only a
  // per-lead relay address. Inventing one would be worse than having none.
  ["Zillow leads carry no phone number", za?.phone === null && zb?.phone === null],
  ["Zillow relay address threads both messages together",
    za?.email === zb?.email && !!za?.email?.includes("convo.zillow.com")],
  ["thread explains why there is no number to text",
    !!za?.raw.includes("Ask for one before texting")],

  // Squarespace: blank-line separated "Label: value", plus a consent field.
  ["Squarespace parses name, phone and email",
    sq?.name === "Sample Person" && !!sq?.phone?.includes("555-0100")
      && sq?.email === "sample@example.com"],
  ["Squarespace carries the enquiry into the summary",
    !!sq?.summary.includes("3 bedroom")],
  ["SMS consent is captured verbatim",
    !!sq?.consent?.disclosureText.includes("Reply STOP to cancel")],
  // The disclosure covers service updates and reminders, not marketing, so a
  // separate opt-in is still required before any nurture campaign.
  ["consent is recorded as transactional, not marketing",
    sq?.consent?.purpose === "transactional"],

  // Whether anyone may be texted turns entirely on these four. An unticked box
  // keeps its line and loses its value -- confirmed from two real submissions
  // of this form, where the unlabelled newsletter checkbox arrives as
  // ": Subscribe for news + updates" ticked and as a bare ":" unticked.
  ["an unticked consent box records NO consent", sqNo?.consent === null],
  ["the rest of an unticked submission still parses",
    sqNo?.name === "Sample Prospect" && !!sqNo?.phone?.includes("555-0142")],
  ["a consent value of \"No\" is not read as agreement", sqDecl?.consent === null],
  ["an empty unlabelled checkbox really is empty",
    !sqNo?.raw.match(/^:[ \t]*\S/m)],

  // Squarespace chrome is the same three lines every time and belongs on none
  // of them.
  ["the Squarespace footer is stripped from the thread",
    !sq?.raw.includes("Manage Submissions")
      && !sq?.raw.includes("look like spam")
      && !sq?.raw.includes("Sent via form submission")],
  ["stripping the chrome leaves the submission intact",
    !!sq?.raw.includes("3 bedroom") && !!sq?.raw.includes("Sample Person")],

  // The form's name is in the subject and is the only statement of what the
  // submitter thought they were doing.
  ["a maintenance form files as maintenance, not as a lead",
    sqMaint?.category === "maintenance"],
  ["an enquiry form still files as a prospect", sq?.category === "prospect"],
  ["the maintenance submission keeps its detail",
    !!sqMaint?.summary.includes("water heater")],

  // Court eFiling: values are tab-separated table cells, not "Label: value".
  ["court filing email is recognised", isCourtFilingEmail(COURT_FILING)],
  ["case number parsed from tab-separated cell", cf.caseNumber === "26CV000973-690"],
  ["case style splits into plaintiff and defendant",
    cf.plaintiff === "Sample Holdings LLC" && cf.defendant === "Sample Defendant"],
  ["filing type parsed", cf.filingType === "Voluntary Dismissal"],
  ["status parsed from the notice", cf.status === "Accepted"],
  ["envelope number dedupes redelivery", cf.envelopeNumber === "7689456"],
  ["stamped-copy link captured", !!cf.documentUrl?.includes("ViewDocuments")],
  ["submitted timestamp parsed", !!cf.submittedAt],
  // Before the clerk accepts it, the subject names the ENVELOPE as the case.
  ["an envelope number is not read as a case number",
    parseCourtFiling({ ...COURT_FILING, subject: "Filing Submitted for Case: 8834501; Envelope Number: 8834501",
      text: "Filing Submitted\nEnvelope Number: 8834501" }).caseNumber === null],
  ["empty clerk comments are not the next line of the email", cf.comments === null],
  ["a rejection carries the clerk's reason",
    parseCourtFiling({ ...COURT_FILING, text: COURT_FILING.text.replaceAll("Accepted", "Rejected")
      .replace("Rejected Comments\t", "Rejected Comments\tSummons form is out of date") }).comments
      === "Summons form is out of date"],
  // A court filing must never become a conversation in the shared inbox.
  ["court filing does not route into the shared inbox",
    routeEmail(COURT_FILING) === null],
];

let failed = 0;
for (const [name, ok] of checks) {
  console.log(`${ok ? "  ok" : "FAIL"}  ${name}`);
  if (!ok) failed++;
}
console.log(`\n${checks.length - failed}/${checks.length} passed`);
process.exit(failed ? 1 : 0);
