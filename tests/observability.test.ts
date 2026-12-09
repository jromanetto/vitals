import { test } from "node:test";
import assert from "node:assert/strict";
import { stripUrl, stripUrlsInText, scrubProperties } from "../lib/observability/config";

test("stripUrl retire query string et fragment", () => {
  assert.equal(stripUrl("https://vitals.club/reset-password?token=abc#x"), "https://vitals.club/reset-password");
  assert.equal(stripUrl("/biomarkers/ldl#notes"), "/biomarkers/ldl");
  assert.equal(stripUrl("/dashboard"), "/dashboard");
});

test("stripUrlsInText nettoie les URL dans un message", () => {
  assert.equal(
    stripUrlsInText("fetch failed for https://a.example/x?email=a@b.c then"),
    "fetch failed for https://a.example/x then",
  );
});

test("scrubProperties nettoie $current_url, $referrer et les frames d'exception", () => {
  const out = scrubProperties({
    $current_url: "https://vitals.club/login?from=/x",
    $referrer: "https://ref.example/?q=1",
    $exception_list: [
      { value: "boom at https://vitals.club/a?b=c", stacktrace: { frames: [{ filename: "https://vitals.club/_next/x.js?v=1" }] } },
    ],
  });
  assert.equal(out.$current_url, "https://vitals.club/login");
  assert.equal(out.$referrer, "https://ref.example/");
  const ex = (out.$exception_list as Array<{ value: string; stacktrace: { frames: Array<{ filename: string }> } }>)[0];
  assert.equal(ex.value, "boom at https://vitals.club/a");
  assert.equal(ex.stacktrace.frames[0].filename, "https://vitals.club/_next/x.js");
});

test("/api/observability-test : 404 sans secret valide, 500 + JR_OBSERVABILITY_TEST sinon", async () => {
  const { GET } = await import("../app/api/observability-test/route");
  const call = (h?: string) =>
    GET(new Request("http://localhost/api/observability-test", { headers: h === undefined ? {} : { "x-observability-secret": h } }));

  delete process.env.OBSERVABILITY_TEST_SECRET;
  assert.equal((await call("anything")).status, 404);

  process.env.OBSERVABILITY_TEST_SECRET = "s3cret-test-value";
  assert.equal((await call()).status, 404);
  assert.equal((await call("short")).status, 404);
  assert.equal((await call("s3cret-test-valuX")).status, 404);

  const res = await call("s3cret-test-value");
  assert.equal(res.status, 500);
  const body = (await res.json()) as { error: string };
  assert.match(body.error, /^JR_OBSERVABILITY_TEST /);
});
