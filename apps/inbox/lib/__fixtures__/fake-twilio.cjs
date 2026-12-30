/* Loaded into `next start` with NODE_OPTIONS=--require, so a check can press
   real buttons without a real phone buzzing. Every text is written to
   $FAKE_TWILIO_LOG as one line of JSON. A number ending 0999 is refused. */
const fs = require("node:fs"), http = require("node:http"), https = require("node:https");
const LOG = process.env.FAKE_TWILIO_LOG;
if (LOG && !global.__fakeTwilio) {
  global.__fakeTwilio = true;
  const srv = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => { raw += c; });
    req.on("end", () => {
      const p = new URLSearchParams(raw), bad = /0999$/.test(p.get("To") ?? "");
      fs.appendFileSync(LOG, `${JSON.stringify({ to: p.get("To"), body: p.get("Body"), url: p.get("Url") ?? undefined, bad })}\n`);
      res.writeHead(bad ? 400 : 201, { "content-type": "application/json" });
      res.end(JSON.stringify(bad ? { code: 21211, message: "refused", status: 400 } : { sid: `SM${Date.now()}${Math.random()}`, status: "queued" }));
    });
  });
  srv.listen(0, "127.0.0.1"); srv.unref();
  const real = https.request;
  https.request = function (o, ...rest) {
    const host = o?.hostname ?? o?.host ?? "";
    if (!/twilio\.com$/.test(host)) return real.call(this, o, ...rest);
    return http.request({ ...o, protocol: "http:", hostname: "127.0.0.1", host: "127.0.0.1", port: srv.address().port, agent: undefined }, ...rest);
  };
}
