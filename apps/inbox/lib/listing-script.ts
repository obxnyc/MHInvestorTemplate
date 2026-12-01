/**
 * The Google Apps Script that lives in the Gmail inbox the alerts arrive in.
 *
 * Why a script in the inbox, and not a forward to the app: the forward to
 * Postmark is the path that has never carried one email (see "Five fixes
 * downstream of a pipe that never carried water"). A script runs as the
 * mailbox's own owner, on Google's machines, free, every five minutes; it
 * needs no Google Cloud project, no OAuth app and no server of ours.
 *
 * It finds alert emails by WHO SENT THEM, so no Gmail filter has to be set up
 * first; anything else can be sent in by giving it the label "deal-alerts".
 * An email is marked done ("deal-alerts-done") only when the app said it took
 * it, so a failed read is offered again on the next run rather than lost.
 *
 * The key is written in by the server for an admin who asked for it. It is
 * the only copy anybody handles, and it is pasted once.
 */

export const ALERT_SENDERS = [
  "crexi.com", "loopnet.com", "zillow.com", "realtor.com", "mobilehomeparkstore.com",
  "mhbay.com", "mhvillage.com", "bizbuysell.com", "craigslist.org", "landwatch.com", "redfin.com",
];

export function listingScript(appUrl: string, key: string) {
  const query = `(from:(${ALERT_SENDERS.join(" OR ")}) OR label:deal-alerts) -label:deal-alerts-done newer_than:2d`;
  return `// Larabee deal alerts -- sends new listing alerts from this inbox to the app.
// Paste all of this into https://script.google.com (New project), save,
// choose "install" in the function menu at the top, press Run, and allow it.
// After that it runs by itself every five minutes.

const APP = ${JSON.stringify(`${appUrl.replace(/\/$/, "")}/api/listings/inbound`)};
const KEY = ${JSON.stringify(key)};
const QUERY = ${JSON.stringify(query)};

function run() {
  const done = GmailApp.getUserLabelByName("deal-alerts-done") || GmailApp.createLabel("deal-alerts-done");
  GmailApp.getUserLabelByName("deal-alerts") || GmailApp.createLabel("deal-alerts");
  const threads = GmailApp.search(QUERY, 0, 15);
  for (const thread of threads) {
    let ok = true;
    for (const m of thread.getMessages()) {
      const r = UrlFetchApp.fetch(APP, {
        method: "post",
        contentType: "application/json",
        headers: { Authorization: "Bearer " + KEY },
        muteHttpExceptions: true,
        payload: JSON.stringify({
          messageId: m.getId(),
          from: m.getFrom(),
          subject: m.getSubject(),
          date: m.getDate().toISOString(),
          html: m.getBody().slice(0, 300000),
          text: m.getPlainBody().slice(0, 100000),
        }),
      });
      if (r.getResponseCode() >= 300) { ok = false; console.log(m.getSubject() + ": " + r.getResponseCode() + " " + r.getContentText().slice(0, 300)); }
    }
    if (ok) thread.addLabel(done);
  }
}

function install() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("run").timeBased().everyMinutes(5).create();
  run();
}
`;
}
